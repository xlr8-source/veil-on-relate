import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import uiText from '../../../../contracts/ui_text.json';
import demoReplays from '../../fixtures/demo-replays.json';
import recorded from '../../fixtures/demo-recorded.json';
import healthDemo from '../../fixtures/health_demo.json';
import tryAsking from '../../fixtures/try_asking.json';
import type { BoundBlock } from '../../contracts/card';
import { parseUiPayload, type Answer, type CypherBlock } from '../../contracts/ui';
import { RECORDED_LABEL, recordedKicker } from '../../chat/strings';
import type { GraphData } from '../../backend/types';
import { defaultView } from '../../agent/defaultView';
import { toRows } from '../../agent/rows';
import { runTool } from '../../agent/tools';
import { createPageEngine } from '../../relate/pageEngine';
import { ComposedView } from '../../genui/composed';
import { PAGE_OWN_TAIL, RECORDED_ANSWERS, isRecordedExample, recordedPayload, recordedView, RECORDED_INDEX } from './recordedExamples';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const REPO = join(WEB, '..');

// a figure in a line: a digit, or a number word. Every one has to be a recorded fact.
const NUMBER = /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/i;

// RERECORD-1075 and RERECORD-1083: the recorded set, in the file's order. The showcase questions are the displayed question, asked of the AI through the local door as the page asks it; a showcase question
// whose recordings gave no lead that is true in the store and names its subject (or is the named whole-graph question) is not here (BLOCKED-Q in the lane report), and a hand-written lead never stands in for it.
// Westmere Company Secretaries Limited is recorded by RERECORD-1086 (attempt 1): its lead names the subject and is true in the store (40 links, no control link).
const SHOWCASE = ['recorded-showcase-raven', 'recorded-showcase-anchor', 'recorded-showcase-zorvex', 'recorded-showcase-ostrel', 'recorded-showcase-pelvorn', 'recorded-showcase-westmere', 'recorded-showcase-heath', 'recorded-q158', 'recorded-showcase-loops'];
const IDS = [...SHOWCASE, 'recorded-c01', 'recorded-c02'];
// the one showcase example that lights fewer than 8 nodes, by id, with its exact count: what Harrow Wood Labs Ltd's answer names is the chain (4), the sister company Ember Software Ltd (1) and its secretary
// Westmere Company Secretaries Limited (1). Nothing is lit to make up the number.
const FEWER_THAN_EIGHT: Record<string, number> = { 'recorded-q158': 6 };
// Orbit ruling (#1075): a whole-graph question has no subject, so its lead need not name one. Named by id, and such an example still lights at least eight nodes and has no focus node.
const NO_SUBJECT = new Set(['recorded-showcase-loops']);
// The curated cards whose row provenance must be shown separately from the lead (#1075).
const CURATED = new Set(['recorded-showcase-anchor', 'recorded-showcase-zorvex', 'recorded-q158', 'recorded-showcase-loops']);
// the refusal line of the live loop, in any words: "did not draw", "could not be drawn", "was not drawn", "failed to draw"
const NOT_DRAWN = /\b(?:did not|didn't|could not|couldn't|cannot|can't|unable to|failed to|refused to|never)\s+(?:be\s+)?draw|\bnot\s+(?:be\s+)?drawn/i;

// the eight turns of that run whose page-drawn content was wrong (U2 rescore): never picked
// (and the first pass's wrong ones from this run: Q007 gave Thistle Management Limited's date to Wanda B.; Q015 "One match", Q132, Q118, Q248, C03 and C04 failed to answer or said 5 companies for 56)
const WRONG_CONTENT = ['Q066', 'Q075', 'Q138', 'Q139', 'Q145', 'Q178', 'Q206', 'Q268', 'Q007', 'Q015', 'Q132', 'Q118', 'Q248', 'C03', 'C04'];

describe('the showcase picks', () => {
  it('each example with a question, the recorded answer line, at least one query, and facts', () => {
    expect(RECORDED_ANSWERS.map((e) => e.id)).toEqual(IDS);
    for (const e of RECORDED_ANSWERS) {
      expect(e.question.trim(), e.id).not.toBe('');
      expect(e.answer.trim(), e.id).not.toBe('');
      expect(e.queries.length, e.id).toBeGreaterThan(0);
      expect(e.facts.length, e.id).toBeGreaterThan(0);
      for (const q of e.queries) { expect(q.cypher, e.id).toMatch(/^MATCH /); expect(q.cypher, e.id).not.toMatch(/\b(CREATE|MERGE|SET|DELETE|REMOVE|DROP)\b/i); }
    }
  });

  it('ids are plain example ids (a saved case keeps one), and no id or question repeats', () => {
    const ids = RECORDED_ANSWERS.map((e) => e.id);
    expect(new Set(ids).size).toBe(IDS.length);
    for (const id of ids) expect(id, id).toMatch(/^[a-z0-9-]{1,40}$/);
    expect(new Set(RECORDED_ANSWERS.map((e) => e.question)).size).toBe(IDS.length);
  });

  it('each answer has recording provenance', () => {
    for (const e of RECORDED_ANSWERS) {
      expect(e.turn.id, e.id).toMatch(/^(?:C0[12]|S0[1-9])$/);
      expect(WRONG_CONTENT, e.id).not.toContain(e.turn.id);
      expect(e.recorded_on ?? recorded.recorded.date, e.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.turn.n, e.id).toBeGreaterThan(0);
    }
    expect(recorded.recorded).toMatchObject({ model: 'claude-haiku-5-5' });
    expect(recorded.recorded.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  // OWNER-1034 B fix pass (review B1): whether the page drew the answer card for a turn is a fact about that turn, so it is on the item, not on the file. A card can fall back in the run.
  it('whether the page accepted the turn\'s card is said on each item, never for the whole file', () => {
    expect('accepted_card' in recorded.recorded).toBe(false);
    for (const item of recorded.items) expect(typeof (item as { accepted_card?: unknown }).accepted_card, item.id).toBe('boolean');
  });

  // OWNER-1034 B fix pass (review B1): the old pick Q102 said "243 people and 69 entities as owners", but its query counts every person and entity node. It stays dropped.
  // OWNER-1065 C and E: the Arabic examples (Q197, Q128, Q217) and the French one (Q117) are gone too (noArabic.test.ts holds that); every pick is in English.
  it('the false Q102 is gone, and every pick is an English question', () => {
    expect(RECORDED_ANSWERS.map((e) => e.id)).not.toContain('recorded-q102');
    expect(RECORDED_ANSWERS.map((e) => e.answer).join(' ')).not.toContain('as owners');
    expect(RECORDED_ANSWERS.map((e) => e.language)).toEqual(RECORDED_ANSWERS.map(() => 'en'));
  });

  it('covers chains, a loop, direct holdings and charts', () => {
    const types = RECORDED_ANSWERS.map((e) => e.type);
    for (const type of ['chain', 'loop', 'holdings', 'chart']) expect(types).toContain(type);
  });

  // RENAME-1078: whole files, no allow-list. The recorded file, the worked example, the shipped graph and the snapshot rows are read as they are on disk, so a name in a row or a query card counts too.
  it('the content is halal: no alcohol, gambling, pork, tobacco or adult word anywhere in the recorded file, the worked example, the demo graph or the snapshot rows', () => {
    const files = [
      join(WEB, 'src', 'fixtures', 'demo-recorded.json'),
      join(WEB, 'src', 'fixtures', 'demo-owners.json'),
      join(WEB, 'public', 'data', 'demo', 'graph.json'),
      ...['Company', 'Entity', 'Person'].map((label) => join(REPO, 'snapshots', 'demo', 'nodes', `${label}.jsonl`)),
    ];
    for (const file of files) {
      const text = readFileSync(file, 'utf8').toLowerCase();
      for (const bad of ['brew', 'wine', 'beer', 'liquor', 'alcohol', 'casino', 'gambl', 'betting', 'pork', 'tobacco', 'lottery', 'adult', 'porn']) {
        expect(text.includes(bad), `${file} holds "${bad}"`).toBe(false);
      }
    }
  });
});

// REVIEW-1075 P1-2: a visitor cannot read a tool's name, so no line of a recorded example holds one. The page's own binder bans the same words in a lead (agent/bind.ts PLUMBING).
const TOOL_WORDS = /\b(?:owner_view|owners_of|find_anyone|cycles_of|loops_anywhere|company_view|company_profile|insight_flags|read_cypher|held_outside_uk|outside_uk|path count|relate path)\b|[a-z0-9]+_[a-z0-9]+/i;
/** The strings a card shows: the values of its blocks, not their field names, kinds, ids or lit sets. */
const STRUCTURE = new Set(['k', 'kind', 'key', 'variant', 'type', 'id', 'src', 'dst', 'edge', 'refs', 'lit', 'node', 'nodes', 'edges']);
const wordsOf = (x: unknown): string[] => typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(wordsOf)
  : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => (STRUCTURE.has(k) ? [] : wordsOf(v))) : [];
describe('no recorded line holds a tool name', () => {
  it.each(RECORDED_ANSWERS)('$id: the answer, the card lead, the card\'s second line, the summary and the card text are free of tool names', (e) => {
    expect(e.answer).not.toMatch(TOOL_WORDS);
    expect(e.view.lead).not.toMatch(TOOL_WORDS);
    expect(e.view.more ?? '').not.toMatch(TOOL_WORDS);
    expect(e.summary).not.toMatch(TOOL_WORDS);
    expect(wordsOf(e.view.blocks).filter((w) => TOOL_WORDS.test(w)), e.id).toEqual([]);
  });
  it('the guard bites: a lead that says "owner_view" or "path count" is caught', () => {
    expect('according to the owner_view total').toMatch(TOOL_WORDS);
    expect('the relate path count adds ten more').toMatch(TOOL_WORDS);
    expect('Zorvex Q. holds or serves 120 companies.').not.toMatch(TOOL_WORDS);
  });
});

// OWNER-1065 D (owner #1066), restored by REVIEW-1075 P1-3: a recorded chain line is the page's own sentence for that company, never a second wording. It is the sentence the page's owners_of view writes from
// the same rows; the AI ran the tool, the page wrote the line. Raven, Heath and Harrow Wood.
describe("a recorded chain line is the page's own sentence for that company", () => {
  const graph = JSON.parse(readFileSync(join(WEB, 'public', 'data', 'demo', 'graph.json'), 'utf8')) as GraphData;
  const engine = createPageEngine(graph);
  it.each(['recorded-showcase-raven', 'recorded-showcase-heath', 'recorded-q158'])('%s: the answer and the card lead are what the page writes for owners_of on its subject', async (id) => {
    const e = RECORDED_ANSWERS.find((item) => item.id === id)!;
    const run = await runTool(engine, 'owners_of', { id: e.subject, max_depth: 8 });
    const lead = defaultView([toRows(run, 'r1')])!.lead;
    expect(e.answer).toBe(lead);
    expect(e.view.lead).toBe(lead);
  });
  it('the three say "traces to" or "controls" the way the page does: a link under 50 percent says "traces to", and nothing says "ultimately owns"', () => {
    expect(RECORDED_ANSWERS.find((e) => e.id === 'recorded-showcase-raven')!.answer).toMatch(/ traces to /);
    expect(RECORDED_ANSWERS.find((e) => e.id === 'recorded-showcase-heath')!.answer).toMatch(/ traces to /);
    expect(RECORDED_ANSWERS.find((e) => e.id === 'recorded-q158')!.answer).toMatch(/ controls /);   // every link is 75 percent or more
    for (const e of RECORDED_ANSWERS) expect(e.answer, e.id).not.toMatch(/ultimately owns/i);
  });
});

// Orbit #1078 item 2, #1074: Harrow Wood Labs Ltd keeps the strict chain answer (Nadia Y. through Heath Engineering Ltd and Lark Labs Ltd) and adds one line about what sits nearby but outside the chain.
describe('Harrow Wood Labs Ltd: the strict chain, and Westmere nearby but not in control', () => {
  const e = RECORDED_ANSWERS.find((x) => x.id === 'recorded-q158')!;
  const NEARBY = 'Nearby, not in control: Westmere Company Secretaries Limited (secretary of the sister company Ember Software Ltd).';
  it('the answer is the chain only: Nadia Y., Heath Engineering Ltd and Lark Labs Ltd, and Westmere is not in it', () => {
    expect(e.answer).toBe('Nadia Y. controls Harrow Wood Labs Ltd through Heath Engineering Ltd and Lark Labs Ltd: 3 links, each 75 percent or more.');
    expect(e.answer).not.toMatch(/Westmere/);
    expect(e.view.lead).not.toMatch(/Westmere/);
  });
  it('the card adds exactly the one line, as its second line, and it names Westmere only as the secretary of the sister company', () => {
    expect(e.view.more).toBe(NEARBY);
    expect(recordedView({ id: e.id, question: e.question }).more).toBe(NEARBY);
    expect(renderToString(h(ComposedView, { view: recordedView({ id: e.id, question: e.question }) }))).toContain('Nearby, not in control: Westmere Company Secretaries Limited');
  });
  it('every word of that line is a recorded store value: the sister company, its secretary and the role are the rows of a recorded query', () => {
    const nearby = e.queries.find((q) => q.name === 'harrow_nearby_secretary')!;
    expect(nearby.cypher).toMatch(/OFFICER_OF/);
    expect(nearby.rows).toHaveLength(1);
    const row = nearby.rows[0] as Record<string, unknown>;
    expect(NEARBY).toContain(String(row.secretary));
    expect(NEARBY).toContain(String(row.sister));
    expect(row.role).toBe('corporate-secretary');
    expect(NEARBY).toContain('secretary');
  });
  it('Westmere is lit with its sister company and the chain, and the lit set is the 6 of the named exception', () => {
    for (const id of ['p:W0156', 'c:ZZ030395', 'c:ZZ030396', 'c:ZZ030397', 'c:ZZ030399', 'e:W0499']) expect(e.lit, id).toContain(id);
    expect(e.lit).toHaveLength(6);
    expect(e.subject).toBe('c:ZZ030397');
  });
});

describe('every figure in a recorded line is a recorded store value', () => {
  const rowOf = (e: (typeof RECORDED_ANSWERS)[number], q: number, r: number) => e.queries[q]!.rows[r] as Record<string, unknown>;

  it('each fact is in the line, and equals the value in the row it points at (or the row count)', () => {
    for (const e of RECORDED_ANSWERS) {
      for (const f of e.facts) {
        expect(e.answer, `${e.id} ${f.shown}`).toContain(f.shown);
        if ('rows' in f && f.rows !== undefined) expect(e.queries[f.query]!.rows.length, `${e.id} ${f.shown}`).toBe(f.rows);
        else {
          expect(rowOf(e, f.query, f.row!)[f.column!], `${e.id} ${f.shown}`).toStrictEqual(f.value);
          // a number or a date in the line is the value as it is: no rounding, no other format
          if (/\d/.test(f.shown)) expect(String(f.value), `${e.id} ${f.shown}`).toBe(f.shown);
        }
      }
    }
  });

  it('no figure of a line is left unaccounted for: take the recorded facts out and no digit and no number word ("One owner") remains', () => {
    for (const e of RECORDED_ANSWERS) {
      let left = e.answer;
      for (const f of [...e.facts].sort((a, b) => b.shown.length - a.shown.length)) left = left.split(f.shown).join(' ');
      expect(left, e.id).not.toMatch(NUMBER);
    }
  });

  it('the guard bites: a changed figure is caught', () => {
    const e = RECORDED_ANSWERS.find((x) => x.id === 'recorded-showcase-zorvex')!;
    const wrong = e.answer.replace('120', '121');
    expect(wrong).not.toBe(e.answer);
    let left = wrong;
    for (const f of e.facts) left = left.split(f.shown).join(' ');
    expect(left).toMatch(NUMBER);
  });
});

// OWNER-1034 B fix pass (review B1): a figure can be in the store and the line still say the wrong thing about it ("243 people ... as owners": 243 is every Person node, not the owners). So the
// words of a line that name a link between a company and who is behind it must be the link its queries follow: owner, holder, holds, controls need a query over CONTROLS; officer, director,
// appointed, nominee need OFFICER_OF; "directly" needs the query to be one step (no variable-length path). It is a keyword check, so it catches a line that names a link no query follows; it is
// not a proof that a line is true, and a human read of each line against its rows stays the gate (node scripts/check-recorded.mjs re-runs the queries themselves).
const LINK_WORDS: { says: RegExp; needs: (cypher: string[]) => boolean; why: string }[] = [
  { says: /\b(owners?|owned|owns|holds?|holders?|holdings?|held|controls?|controlled)\b/i, needs: (c) => c.some((q) => /:CONTROLS\b/.test(q)), why: 'a query over CONTROLS' },
  { says: /\b(officers?|directors?|appointed|nominees?)\b/i, needs: (c) => c.some((q) => /:OFFICER_OF\b/.test(q)), why: 'a query over OFFICER_OF' },
  { says: /\bdirectly\b/i, needs: (c) => c.some((q) => /:CONTROLS\b/.test(q)) && !c.some((q) => /\*\d*\.\./.test(q)), why: 'one step, not a variable-length path' },
];
// The store's own strings in a line (a company or person name, a date, a status: a fact whose value is a string) are not claims, so "Alderbrook Holdings Ltd" does not say "holds".
const claimsWithoutQuery = (answer: string, facts: readonly { shown: string; value?: unknown }[], cypher: string[]): string[] => {
  const said = facts.filter((f) => typeof f.value === 'string').reduce((t, f) => t.split(f.shown).join(' '), answer);
  return LINK_WORDS.filter((w) => w.says.test(said) && !w.needs(cypher)).map((w) => `"${w.says.exec(said)![0]}" needs ${w.why}`);
};

describe('a line says what its queries count', () => {
  it('every recorded line names only the links its own queries follow', () => {
    for (const e of RECORDED_ANSWERS) expect(claimsWithoutQuery(e.answer, e.facts, e.queries.map((q) => q.cypher)), e.id).toEqual([]);
  });

  it('the guard bites: the dropped Q102 line (every person and entity node, said to be owners) is caught, and so is an "officer" over an owners query', () => {
    const totals = 'MATCH (c:Company) WITH count(c) AS companies MATCH (p:Person) WITH companies, count(p) AS people MATCH (e:Entity) RETURN companies, people, count(e) AS entities';
    expect(claimsWithoutQuery('The graph holds 488 companies, with 243 people and 69 entities as owners.', [], [totals])).toEqual(['"holds" needs a query over CONTROLS']);
    expect(claimsWithoutQuery('488 companies, with 243 people and 69 entities as owners.', [], [totals])).toEqual(['"owners" needs a query over CONTROLS']);
    const owners = RECORDED_ANSWERS.find((e) => e.id === 'recorded-showcase-raven')!.queries[0]!.cypher;
    expect(claimsWithoutQuery('Nadia Y. is an officer of Harrow Wood Labs Ltd.', [], [owners])).toEqual(['"officer" needs a query over OFFICER_OF']);
    expect(claimsWithoutQuery('Nadia Y. controls Harrow Wood Labs Ltd directly.', [], [owners])).toEqual(['"directly" needs one step, not a variable-length path']);
    expect(claimsWithoutQuery('Alderbrook Holdings Ltd is dissolved.', [{ shown: 'Alderbrook Holdings Ltd', value: 'Alderbrook Holdings Ltd' }], [totals])).toEqual([]);
  });

  it('a ranged ownership query cannot support "directly" alongside an unrelated one-hop query', () => {
    const [chain, band] = RECORDED_ANSWERS.find((e) => e.id === 'recorded-showcase-raven')!.queries;
    const lead = 'An owner controls Raven Partners Ltd directly.';
    const direct = 'MATCH (owner)-[:CONTROLS]->(:Company {id: $id}) RETURN owner.id';
    expect(claimsWithoutQuery(lead, [], [direct])).toEqual([]);
    expect(claimsWithoutQuery(lead, [], [chain!.cypher, band!.cypher])).toEqual(['"directly" needs one step, not a variable-length path']);
  });
});

describe('the list: the recorded ones are their own list, and Brindle stays the first worked example', () => {
  it('RECORDED_INDEX holds the recorded ones in the file\'s order, each flagged recorded, with the question as asked', () => {
    expect(RECORDED_INDEX).toHaveLength(IDS.length);
    expect(RECORDED_INDEX.map((i) => i.id)).toEqual(RECORDED_ANSWERS.map((e) => e.id));
    expect(RECORDED_INDEX.map((i) => i.question)).toEqual(RECORDED_ANSWERS.map((e) => e.question));
    expect(RECORDED_INDEX.every((i) => i.recorded === true)).toBe(true);
  });
  it('the demo worked examples are not touched: the index Explore hands the chat has Brindle first and no recorded answer in it', () => {
    expect(demoReplays.items[0]!.question).toBe('Who controls Brindle Property Ltd?');
    expect(demoReplays.items.some((i) => 'recorded' in i)).toBe(false);
    expect(demoReplays.items.some(isRecordedExample)).toBe(false);
  });
  it('isRecordedExample knows the recorded ones by id and not the others', () => {
    expect(RECORDED_ANSWERS.every((e) => isRecordedExample({ id: e.id, question: e.question }))).toBe(true);
    expect(demoReplays.items.some(isRecordedExample)).toBe(false);
  });
  it('the worked example Brindle is still the demo store worked example the terminal verifier reads (query card unchanged)', () => {
    const card = JSON.parse(readFileSync(join(WEB, 'src', 'fixtures', 'demo-owners.json'), 'utf8'));
    expect(card.replay.question).toBe('Who controls Brindle Property Ltd?');
    expect(card.replay.store.manifest_sha256).toBe(recorded.store.manifest_sha256);
  });
});

describe('the card each one draws', () => {
  const payloadOf = (id: string) => { const e = RECORDED_ANSWERS.find((x) => x.id === id)!; return { e, ui: recordedPayload({ id: e.id, question: e.question }) }; };

  it('is a valid ui payload: the recorded line as the answer and the query as a Cypher block', () => {
    for (const e of RECORDED_ANSWERS) {
      const ui = recordedPayload({ id: e.id, question: e.question });
      expect(() => parseUiPayload(JSON.parse(JSON.stringify(ui))), e.id).not.toThrow();
      expect(ui.components.map((c) => c.kind), e.id).toEqual(['answer', 'cypher_block']);
      const [answer, cypher] = ui.components as [Answer, CypherBlock];
      expect(answer.text, e.id).toBe(e.answer);
      expect(cypher.queries.map((q) => q.text), e.id).toEqual(e.queries.map((q) => q.cypher));
      expect(cypher.queries.map((q) => q.params), e.id).toEqual(e.queries.map((q) => q.params));
    }
  });

  // OWNER-1034-B2: the card is the page's bound view of the run, as it came. The lead is the answer line; the page's footer (it says Relate runs here) and the next-question chips (they ask
  // the AI) are left off, because nothing ran in this tab and no key is on.
  it('is the recorded view: its lead is the line, its parts are the ones the page drew, with no footer and no next-question chips', () => {
    for (const e of RECORDED_ANSWERS) {
      const view = recordedView({ id: e.id, question: e.question });
      expect(view.lead, e.id).toBe(e.answer);
      expect(view.footer, e.id).toBeNull();
      expect(view.blocks.some((b) => b.k === 'next'), e.id).toBe(false);
      expect(view.blocks.length, e.id).toBeGreaterThan(0);
      expect(view.blocks.map((b) => b.k), e.id).toEqual(e.view.blocks.filter((b) => b.k !== 'next').map((b) => b.k));
    }
  });

  // OWNER-1071 (owner #1071): the line the live loop writes when the page refuses a card ("The answer card could not be drawn...") was baked into five recordings; a recorded example never shows it.
  it('no recorded example shows "could not be drawn", on the card as it renders or anywhere in what it plays', () => {
    expect(RECORDED_ANSWERS).toHaveLength(IDS.length);
    for (const e of RECORDED_ANSWERS) {
      const item = { id: e.id, question: e.question };
      expect(renderToString(h(ComposedView, { view: recordedView(item) })), e.id).not.toMatch(/could not be drawn/i);
      expect(JSON.stringify([recordedView(item), recordedPayload(item)]), e.id).not.toMatch(/could not be drawn/i);
    }
  });

  it('no card note, and nothing a recorded example plays, says the page did not draw a card, in any words', () => {
    for (const bad of ['The page did not draw this card.', 'The answer card could not be drawn.', 'This card was not drawn by the page.', "The page couldn't draw a card.", 'The page failed to draw the card.']) expect(bad).toMatch(NOT_DRAWN);
    for (const fine of ['The page drew the card from verified Relate rows.', RECORDED_ANSWERS.find((e) => e.id === 'recorded-c01')!.card_note!]) expect(fine).not.toMatch(NOT_DRAWN);
    for (const e of RECORDED_ANSWERS) {
      const item = { id: e.id, question: e.question };
      expect(e.card_note ?? '', e.id).not.toMatch(NOT_DRAWN);
      expect(JSON.stringify([recordedView(item), recordedPayload(item)]), e.id).not.toMatch(NOT_DRAWN);
    }
  });

  // OWNER-1034-B2 (owner #1043): at least one recorded example is a chart. The bars are the page's bound `bars` block; each value is one the store gives (the second block of this file runs the queries).
  it('at least one recorded example is a chart, and its bars are the values the store gives', () => {
    const charts = RECORDED_ANSWERS.filter((e) => recordedView({ id: e.id, question: e.question }).blocks.some((b) => b.k === 'bars'));
    expect(charts.map((e) => e.id)).toEqual(['recorded-c01', 'recorded-c02']);
    const bars = (id: string) => (recordedView({ id, question: '' }).blocks.find((b) => b.k === 'bars') as Extract<BoundBlock, { k: 'bars' }>).bars.map((b) => [b.label, b.value, b.text]);
    expect(bars('recorded-c01')).toEqual([['United States', 42, '42'], ['Germany', 7, '7'], ['Luxembourg', 7, '7'], ['Cayman Islands', 5, '5'], ['Switzerland', 5, '5'],
      ['British Virgin Islands', 3, '3'], ['Netherlands', 3, '3'], ['United Arab Emirates', 3, '3'], ['Others (9 places)', 13, '13']]);
    expect(bars('recorded-c02')).toEqual([['Active', 465, '95.3%'], ['Liquidation', 14, '2.9%'], ['Dissolved', 9, '1.8%']]);
    // the same figures, from the recorded store rows of each chart's own query (the places folded into Others sum to 13: the nine below the top eight)
    const country = RECORDED_ANSWERS.find((e) => e.id === 'recorded-c01')!.queries[0]!.rows as { country: string; companies: number }[];
    const known = country.filter((r) => r.country !== '');
    expect(known.slice(0, 8).map((r) => [r.country, r.companies])).toEqual(bars('recorded-c01').slice(0, 8).map(([l, v]) => [l, v]));
    expect(known.slice(8).reduce((n, r) => n + r.companies, 0)).toBe(13);
    const status = RECORDED_ANSWERS.find((e) => e.id === 'recorded-c02')!.queries[0]!.rows as { status: string; companies: number }[];
    expect(status.map((r) => r.companies)).toEqual([465, 14, 9]);
    expect(status.reduce((n, r) => n + r.companies, 0)).toBe(488);
    // a chart the AI did not draw says so, in its own words (card_note), and the other cards do not
    for (const id of ['recorded-c01', 'recorded-c02']) expect(RECORDED_ANSWERS.find((e) => e.id === id)!.card_note).toMatch(/AI asked for this breakdown.*the page drew the chart/);
  });

  // OWNER-1043: a chart question is among the Ask suggestions (the chips of the live panel), in the first row, next to Who controls it.
  it('a chart question is in the Ask suggestion chips', () => {
    const chart = tryAsking.items.filter((i) => i.category === 'charts' && i.show_chip);
    expect(chart.length).toBeGreaterThanOrEqual(1);
    expect(chart[0]).toMatchObject({ id: 'ta-05', chip: 'Chart by country', route: 'agent' });
    expect(tryAsking.items.filter((i) => i.show_chip).slice(0, 2).map((i) => i.chip)).toEqual(['Who controls it', 'Chart by country']);
  });

  const lineOf = (id: string) => { const { e, ui } = payloadOf(id); return { e, line: (ui.components[1] as CypherBlock).shaping }; };
  const tailOf = (e: (typeof RECORDED_ANSWERS)[number]) => (e.accepted_card ? '' : ` ${e.card_note ?? PAGE_OWN_TAIL.trim()}`);

  it('says in its own line that it is recorded, with the date, the Relate version and the row count, no run time (nothing ran in this tab), and what the page drew', () => {
    for (const e of RECORDED_ANSWERS) {
      const { line } = lineOf(e.id);
      const n = e.queries.reduce((k, q) => k + q.rows.length, 0);
      const date = e.recorded_on ?? recorded.recorded.date;
      const rows = `${n} ${n === 1 ? 'row' : 'rows'}`;
      const version = recorded.store.relate;
      const expected = CURATED.has(e.id)
        ? `Lead recorded on ${date} in an AI-assisted run. This card uses ${rows} verified with Relate ${version}.`
        : `Recorded on ${date} from the AI on the demo data with Relate ${version}: ${rows}.${tailOf(e)}`;
      expect(line, e.id).toEqual([expected]);
      expect(line.join(' '), e.id).not.toMatch(/\bms\b|in your browser tab|ran in\b/i);
    }
  });

  it('names no model on any card', () => {
    expect(recorded.recorded.model).toBeTruthy();
    for (const e of RECORDED_ANSWERS) {
      const text = JSON.stringify([payloadOf(e.id).ui, recordedView({ id: e.id, question: e.question })]);
      expect(text, e.id).not.toContain(recorded.recorded.model);
      expect(text, e.id).not.toMatch(/claude|haiku|anthropic/i);
    }
  });

  it('lights the nodes it names on the graph, and only real demo node ids', () => {
    for (const e of RECORDED_ANSWERS) {
      const ui = recordedPayload({ id: e.id, question: e.question });
      expect(ui.sync.highlight.nodes, e.id).toEqual(e.lit);
      expect(ui.sync.focus, e.id).toBe(e.subject);
      for (const id of e.lit) expect(id, e.id).toMatch(/^[cep]:[A-Za-z0-9]{1,32}$/);
    }
  });

  const demoGraph = JSON.parse(readFileSync(join(WEB, 'public', 'data', 'demo', 'graph.json'), 'utf8')) as GraphData;
  const nodeNames = new Map(demoGraph.nodes.map((node) => [node.id, node.text]));

  it.each(RECORDED_ANSWERS.filter((e) => e.type !== 'chart'))('$id lights at least eight demo nodes (or its named count) and names its subject (or is a named whole-graph question)', (e) => {
    const item = { id: e.id, question: e.question };
    const { focus, highlight } = recordedPayload(item).sync;
    const litNodes = new Set(highlight.nodes);
    if (e.id in FEWER_THAN_EIGHT) expect(litNodes.size).toBe(FEWER_THAN_EIGHT[e.id]);
    else expect(litNodes.size).toBeGreaterThanOrEqual(8);
    for (const id of litNodes) expect(nodeNames.has(id), id).toBe(true);
    if (NO_SUBJECT.has(e.id)) { expect(focus).toBeNull(); return; }
    expect(focus).not.toBeNull();
    expect(litNodes.has(focus!)).toBe(true);
    expect(recordedView(item).lead).toContain(nodeNames.get(focus!)!);
  });

  it('only the named whole-graph example has no subject, and it is in the set by id', () => {
    expect([...NO_SUBJECT]).toEqual(['recorded-showcase-loops']);
    for (const e of RECORDED_ANSWERS.filter((x) => x.type !== 'chart')) expect(e.subject === null, e.id).toBe(NO_SUBJECT.has(e.id));
  });

  // REVIEW-1205-F P3 (restored, FIX-1075 P3): "has 2 holders, holdings, sister companies and officers" read as two of each; a total of links of several kinds is never worded as a count of each kind.
  it('no recorded lead or answer reads one total as a count of each kind of link', () => {
    for (const e of RECORDED_ANSWERS) {
      for (const text of [e.answer, e.view.lead]) expect(text, e.id).not.toMatch(/\d+ holders, holdings/);
    }
  });

  it('only the named example lights fewer than eight, and its count is under eight', () => {
    expect(Object.keys(FEWER_THAN_EIGHT)).toEqual(['recorded-q158']);
    for (const n of Object.values(FEWER_THAN_EIGHT)) expect(n).toBeLessThan(8);
    expect(Object.keys(FEWER_THAN_EIGHT).every((id) => RECORDED_ANSWERS.some((e) => e.id === id))).toBe(true);
  });

  const rangeWords = (band: string) => uiText.bands[band.replace(/^(?:shares|votes)_/, '') as keyof typeof uiText.bands];
  const bandCell = (bands: string[]) => {
    const shares = bands.filter((b) => b.startsWith('shares_'));
    const votes = bands.filter((b) => b.startsWith('votes_'));
    // RERECORD-1087: a rights-only band (significant influence, another kind of control) has no range; the rights follow as controllerBand words them.
    const main = shares.length && votes.length ? rangeWords(shares[0]!) : shares.length ? `${rangeWords(shares[0]!)} of shares` : votes.length ? `${rangeWords(votes[0]!)} of votes` : null;
    const rights = ['appoints_directors', 'significant_influence', 'other'].filter((b) => bands.includes(b)).map((b) => uiText.bands[b as keyof typeof uiText.bands]);
    return [...(main ? [main] : []), ...rights].join('; ');
  };
  it('shows filed bands in the table and includes every recorded outside-holder link', () => {
    for (const e of RECORDED_ANSWERS) {
      const bandsByEdge = new Map<string, string[]>();
      const undisplayedOutsideLinks = new Set<string>();
      for (const { edge, bands, edges, outside_link, outside_bands } of e.queries.flatMap((q) => q.rows)) {
        if (typeof edge === 'string' && Array.isArray(bands)) bandsByEdge.set(edge, bands as string[]);
        if (typeof outside_link === 'string') {
          undisplayedOutsideLinks.add(outside_link);
          if (Array.isArray(outside_bands)) bandsByEdge.set(outside_link, outside_bands as string[]);
        }
        // Path query rows return the bands in the same order as the edges.
        if (Array.isArray(edges) && Array.isArray(bands)) {
          edges.forEach((id, i) => bandsByEdge.set(id as string, bands[i] as string[]));
        }
      }
      for (const table of recordedView(e).blocks) {
        if (table.k !== 'table') continue;
        for (const row of table.rows) {
          for (const edge of row.lit?.edges ?? []) {
            undisplayedOutsideLinks.delete(edge);
            const bands = bandsByEdge.get(edge);
            if (!bands) continue;
            const cell = bandCell(bands);
            expect(row.cells.at(-1), `${e.id} ${edge}`).toBe(cell);
            if (/ of (shares|votes)\b/.test(cell)) expect(table.cols.at(-1), e.id).toBe('Shares or votes');
          }
        }
      }
      expect([...undisplayedOutsideLinks], e.id).toEqual([]);
    }
  });

  // RERECORD-1087 (CONTROL-1087 step 5): the card's controllers section is the stored rows of its controller links query, one row per link, with the band words of bandCell.
  describe('the controllers section of a recorded card', () => {
    const names = new Map((JSON.parse(readFileSync(join(WEB, 'public', 'data', 'demo', 'graph.json'), 'utf8')) as GraphData).nodes.map((n) => [n.id, n.text]));
    type Row = { id: string; text: string; lit?: { nodes: string[]; edges: string[] } };
    type Link = { controller: string; company: string; link: string; bands: string[] };
    const SECTIONED = ['recorded-showcase-westmere', 'recorded-showcase-pelvorn'];

    it.each(SECTIONED)('%s: after the list comes the section "Who holds these companies", then one ranked row per controller link', (id) => {
      const blocks = recordedView({ id, question: '' }).blocks;
      const at = blocks.findIndex((b) => b.k === 'section');
      expect(at, id).toBeGreaterThan(-1);
      expect(blocks[at]).toEqual({ k: 'section', title: 'Who holds these companies' });
      const ranked = blocks[at + 1]! as unknown as { k: string; rows: Row[] };
      expect(ranked.k, id).toBe('ranked');
      const links = RECORDED_ANSWERS.find((e) => e.id === id)!.queries.find((q) => q.name.endsWith('controller_links'))!.rows as unknown as Link[];
      expect(ranked.rows.length, id).toBe(links.length);
    });

    it.each(SECTIONED)('%s: each controller row is a row of its controller links query, its text the bandCell words, lit with its link', (id) => {
      const e = RECORDED_ANSWERS.find((x) => x.id === id)!;
      const blocks = recordedView({ id, question: '' }).blocks;
      const ranked = blocks[blocks.findIndex((b) => b.k === 'section') + 1]! as unknown as { rows: Row[] };
      const links = e.queries.find((q) => q.name.endsWith('controller_links'))!.rows as unknown as Link[];
      for (const row of ranked.rows) {
        const hit = links.find((l) => l.controller === row.id && row.text === `holds ${names.get(l.company)} · ${bandCell(l.bands)}`);
        expect(hit, `${id} ${row.id} ${row.text}`).toBeDefined();
        expect(new Set(row.lit?.nodes), `${id} ${row.id}`).toEqual(new Set([hit!.controller, hit!.company]));
        expect(row.lit?.edges, `${id} ${row.id}`).toEqual([hit!.link]);
      }
    });
  });

  it('Westmere lights 21 nodes and 20 links, and Pelvorn 8 nodes and 6 links (CONTROL-1087)', () => {
    const want: Record<string, [number, number]> = { 'recorded-showcase-westmere': [21, 20], 'recorded-showcase-pelvorn': [8, 6] };
    for (const [id, [nodes, links]] of Object.entries(want)) {
      const { lit } = recordedView({ id, question: '' });
      expect(new Set(lit.nodes).size, id).toBe(nodes);
      expect(new Set(lit.edges).size, id).toBe(links);
    }
  });

  it('throws for an id it does not hold', () => {
    expect(() => recordedPayload({ id: 'recorded-nope', question: 'x' })).toThrow();
  });
});

describe('the label', () => {
  it('is "a recorded answer; add your own API key to ask your own question", after "Worked example"', () => {
    expect(RECORDED_LABEL).toBe('a recorded answer; add your own API key to ask your own question');
    expect(recordedKicker(true)).toBe(`Worked example · ${RECORDED_LABEL}`);
  });
  it('where no key can be added (a hosted build) it says only that the answer is recorded', () => {
    expect(recordedKicker(false)).toBe('Worked example · a recorded answer');
    expect(recordedKicker(false)).not.toMatch(/key/i);
  });
});

// The store itself. Needs the relate CLI (RELATE_CLI, or `relate` on PATH); with none installed this block is skipped without a word, so the gate for a release is to run
// `npm run check:recorded` where relate is installed (it exits 1 when it cannot run relate or when any row differs).
const cli = process.env.RELATE_CLI || 'relate';
const haveRelate = spawnSync(cli, ['--version'], { encoding: 'utf8', env: { ...process.env, RELATE_TELEMETRY: 'off' } }).status === 0;
describe.skipIf(!haveRelate)('the store (read-only relate query on the committed demo database)', () => {
  it('node scripts/check-recorded.mjs exits 0: every recorded query returns exactly the recorded rows, and the database is the recorded one', () => {
    const r = spawnSync(process.execPath, [join(WEB, 'scripts', 'check-recorded.mjs')], { encoding: 'utf8', env: { ...process.env, RELATE_TELEMETRY: 'off', RELATE_CLI: cli }, cwd: REPO, timeout: 120_000 });
    expect(r.stderr).toBe('');
    expect(r.stdout).toMatch(new RegExp(`${IDS.length} of ${IDS.length} recorded examples match the store`));
    expect(r.status).toBe(0);
  }, 130_000);

  it('the recorded store fingerprint is the demo health store: the same database the site and make verify use', () => {
    expect(recorded.store.manifest_sha256).toBe(healthDemo.store.sha);
  });
});
