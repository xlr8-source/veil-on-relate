// What the chat draws for a live question (STEP3 S4, design sec 1 step 6, sec 3 answer.ts, sec 4, sec 6). An answer: one answer card (the
// model's text, the measure line by who ran the queries, no claims), then the cards Without AI draws for each tool result, then one Cypher
// block that merges their queries; no envelopes, so the chat shows no Relate time. A failure: one notice card with its line, and nothing
// else. Cards use tool results from the fixture graph and the greeting runs through a scripted client.
import { describe, expect, it } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import { PRODUCT_NAME } from '../contracts/product';
import { parseUiPayload, type Component, type CypherBlock } from '../contracts/ui';
import { createPageEngine } from '../relate/pageEngine';
import { TIER2_OFF_MEMORY } from '../relate/tier2Words';
import { MAX_RESULT_CARDS, agentStep } from './answer';
import { DOOR_CODES, type AgentErrorCode, type ContentBlock, type TurnReply } from './contract';
import { runQuestion, type Outcome } from './loop';
import { noticeStep, noticeText } from './notice';
import { GREETING, NOTICE, RELATE_LINE } from './strings';
import { FIXTURE, scriptedClient, turn } from './testkit';
import { runTool } from './tools';

type Answered = Extract<Outcome, { kind: 'answered' }>;
const engine = createPageEngine(FIXTURE);
const TEXT = 'Hollow Oak Group Ltd holds 75 percent or more of Brindle Mill Foods Ltd.';
const ok = (content: ContentBlock[], stop: string, spent: number, sig: string): TurnReply => ({ ok: true, turn: turn(content, stop, spent, sig) });

/** Build a rendering fixture from actual tool results, in call order. */
async function answered(turns: [string, Record<string, unknown>][][]): Promise<Answered> {
  const tools = await Promise.all(turns.flat().map(([name, input]) => runTool(engine, name, input)));
  const results = tools.flatMap((r) => (r.ok && r.result && !Array.isArray(r.result) ? [r.result] : []));
  return { kind: 'answered', text: TEXT, results, tools, spent_micro: 100, turns: turns.length + 1 };
}

async function greeting(): Promise<Answered> {
  const client = scriptedClient([ok([{ type: 'text', text: 'Hi!' }], 'end_turn', 100, 's')]);
  const out = await runQuestion('Hi!', { engine, client });
  if (out.kind !== 'answered') throw new Error(`greeting refused: ${JSON.stringify(out)}`);
  return out;
}
const kinds = (cs: Component[]) => cs.map((c) => c.kind);
const cypherOf = (cs: Component[]) => cs.find((c): c is CypherBlock => c.kind === 'cypher_block')!;
/** The card Without AI draws for this template and args (the page engine's first part), under the key the answer gives it. */
const withoutAi = async (template: string, args: Record<string, string | number>, key: string) => ({ ...(await engine.run(template, args)).ui.components[0]!, key });

describe('agentStep: an answer', () => {
  it('the answer card first (the model\'s text, the measure line, no claims), then the card Without AI draws, then one Cypher block; no envelopes, so no Relate time', async () => {
    const out = await answered([[['find_anyone', { q: 'Brindle Mill' }], ['cycles_of', { id: 'not a company id' }]], [['owners_of', { id: 'c:ZZ000501' }]]]);
    expect(out.tools.map((t) => [t.name, t.ok])).toEqual([['find_anyone', true], ['cycles_of', false], ['owners_of', true]]);
    const step = agentStep(out, engine);
    expect(step.envelopes).toEqual([]);
    expect(step.source).toBe('agent');
    expect(kinds(step.ui.components)).toEqual(['answer', 'table', 'table', 'cypher_block']);
    expect(step.ui.components[0]).toEqual({
      kind: 'answer', key: 'c0', title: uiText.titles.answer, refs: step.ui.sync.highlight, truncated: false, text: TEXT, measure_text: null, claims: [],
    });
    expect(step.ui.components[2]).toEqual(await withoutAi('owners', { company: 'c:ZZ000501', n: 8 }, 'c2')); // c1 is the name search's own table (find_anyone is a whole-graph question)
    expect(step.ui.components.map((c) => c.key)).toEqual(['c0', 'c1', 'c2', 'c3']);
    expect(step.ui.caption).toBeNull();
    expect(step.state.caption).toBe('');
    // the tools that ran are the source the cards name; a failed or refused call is not one
    expect(step.ui.source).toEqual({ kind: 'answer', tools: ['find_anyone', 'owners_of'], digests: [] });
    expect(step.ui.mascot).toBeNull();
    expect(() => parseUiPayload(step.ui)).not.toThrow();
  });

  it('the Cypher block merges every result\'s query: each once, origin agent, count 1 (no "Ran N times"), none_reason null; shaping and copy text in run order', async () => {
    const out = await answered([[['owners_of', { id: 'c:ZZ000501' }], ['cycles_of', { id: 'c:ZZ000511' }]], [['owners_of', { id: 'c:ZZ000501' }]]]);
    const owners = (await engine.run('owners', { company: 'c:ZZ000501', n: 8 })).ui.components;
    const loops = (await engine.run('loops', { company: 'c:ZZ000511' })).ui.components;
    const [a, b] = [cypherOf(owners), cypherOf(loops)];
    const step = agentStep(out, engine);
    expect(kinds(step.ui.components)).toEqual(['answer', 'table', 'table', 'cypher_block']);   // the same call twice is one card
    const merged = cypherOf(step.ui.components);
    expect(merged).toEqual({
      kind: 'cypher_block', key: 'c3', title: a.title, refs: { nodes: [], edges: [] }, truncated: false,
      queries: [...a.queries, ...b.queries].map((q) => ({ ...q, origin: 'agent', count: 1 })),
      shaping: [...new Set([...a.shaping, ...b.shaping])], copy_text: `${a.copy_text}\n\n${b.copy_text}`, none_reason: null,
    });
  });

  it('a result with no rows keeps its own notice card (as Without AI draws it), and its query', async () => {
    const out = await answered([[['outside_uk', { id: 'c:ZZ000511' }]]]);   // a loop of UK companies: nobody outside the UK
    const step = agentStep(out, engine);
    expect(kinds(step.ui.components)).toEqual(['answer', 'notice', 'cypher_block']);
    expect(step.ui.components[1]).toEqual(await withoutAi('outside', { company: 'c:ZZ000511' }, 'c1'));
    expect(cypherOf(step.ui.components).queries).toHaveLength(1);
  });

  it('the measure line is the one Relate line, only on a Relate engine whose results Relate ran; page tools and anything unknown draw none (owner #1046)', async () => {
    const out = await answered([[['owners_of', { id: 'c:ZZ000501' }]]]);
    const ranBy = (o: Answered, by: 'page' | 'relate_tab' | 'relate_local'): Answered => ({ ...o, results: o.results.map((r) => ({ ...r, ranBy: by })) });
    const measure = (o: Answered, by: string) => (agentStep(o, { ranBy: by as never }).ui.components[0] as { measure_text: string | null }).measure_text;
    expect(measure(out, 'page')).toBeNull();
    expect(measure(ranBy(out, 'relate_tab'), 'relate_tab')).toBe(RELATE_LINE);
    expect(measure(ranBy(out, 'relate_local'), 'relate_local')).toBe(RELATE_LINE);
    expect(measure(out, 'relate')).toBeNull();
  });

  it('AI-REACH S1 review CARRY-1: a whole-graph result is the page\'s work, so on the local door and in the tab the measure line never says Relate ran it', async () => {
    const demo = createPageEngine(FIXTURE);
    const whole = await demo.whole!('top_owners', { k: 3 });
    expect(whole.ranBy).toBe('page');
    const relateRun = { ...(await demo.run('owners', { company: 'c:ZZ000501', n: 8 })), ranBy: 'relate_local' as const };
    const out = await answered([[['owners_of', { id: 'c:ZZ000501' }]]]);
    const measure = (results: Answered['results'], by: 'relate_local' | 'relate_tab') =>
      (agentStep({ ...out, results }, { ranBy: by }).ui.components[0] as { measure_text: string }).measure_text;
    expect(measure([whole], 'relate_local')).toBeNull();
    expect(measure([whole], 'relate_tab')).toBeNull();
    expect(measure([relateRun, whole], 'relate_local')).toBeNull();   // one page result among Relate results: not all Relate's
    expect(measure([relateRun], 'relate_local')).toBe(RELATE_LINE);
    expect(agentStep({ ...out, results: [] }, { ranBy: 'relate_local' }).ui.components[0]).toMatchObject({ measure_text: null });   // B2 FIX-1 M1: nothing ran, so no line
  });

  it('a greeting carries no Relate line, and a failed tool cannot turn model text into an answer', async () => {
    const relateTab = { ranBy: 'relate_tab' } as const;
    const lineOf = (o: Answered) => (agentStep(o, relateTab).ui.components[0] as { measure_text: string | null }).measure_text;
    const textOnly = await greeting();
    expect(textOnly.results).toEqual([]);
    expect(lineOf(textOnly)).toBeNull();
    const client = scriptedClient([
      ok([{ type: 'tool_use', id: 'tu', name: 'cycles_of', input: { id: 'not a company id' } }], 'tool_use', 10, 's1'),
      ok([{ type: 'text', text: 'I could not get that.' }], 'end_turn', 20, 's2'),
    ]);
    expect(await runQuestion('Are there loops?', { engine, client })).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
    expect(JSON.stringify(client.requests[1]!.messages)).toContain('bad_args');
    for (const step of [agentStep(textOnly, relateTab), noticeStep('relate_required')]) {
      expect(JSON.stringify(step.ui)).not.toMatch(/Relate ran|browser tab| ms\b/);
      expect(step.envelopes).toEqual([]);
    }
    const ran = await answered([[['owners_of', { id: 'c:ZZ000501' }]]]);
    expect(lineOf({ ...ran, results: ran.results.map((r) => ({ ...r, ranBy: 'relate_tab' as const })) })).toBe(RELATE_LINE);
  });

  it('at most 8 parts (the ui contract): with more results than fit, the first 6 cards in run order and only their queries', async () => {
    expect(MAX_RESULT_CARDS).toBe(6);
    const calls: [string, Record<string, unknown>][] = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ['owners_of', { id: 'c:ZZ000501', max_depth: n }]);
    const out = await answered([calls.slice(0, 4), calls.slice(4)]);
    expect(out.results).toHaveLength(8);
    const step = agentStep(out, engine);
    expect(step.ui.components).toHaveLength(8);
    expect(kinds(step.ui.components)).toEqual(['answer', ...Array(6).fill('table'), 'cypher_block']);
    for (const [i, n] of [1, 2, 3, 4, 5, 6].entries()) expect(step.ui.components[i + 1]).toEqual(await withoutAi('owners', { company: 'c:ZZ000501', n }, `c${i + 1}`));
    expect(cypherOf(step.ui.components).queries.map((q) => /\*1\.\.(\d+)\]/.exec(q.text)?.[1])).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(() => parseUiPayload(step.ui)).not.toThrow();
  });

  it('the graph lights what the results found (their union, each id once) with the focus on the first result\'s company; the view state says the same', async () => {
    const out = await answered([[['owners_of', { id: 'c:ZZ000503' }], ['owners_of', { id: 'c:ZZ000501' }]]]);
    const first = (await engine.run('owners', { company: 'c:ZZ000503', n: 8 })).ui.sync;
    const second = (await engine.run('owners', { company: 'c:ZZ000501', n: 8 })).ui.sync;
    const step = agentStep(out, engine);
    const nodes = [...new Set([...first.highlight.nodes, ...second.highlight.nodes])];
    const edges = [...new Set([...first.highlight.edges, ...second.highlight.edges])];
    expect(step.ui.sync).toEqual({ highlight: { nodes, edges }, glow: [], focus: 'c:ZZ000503' });
    expect(step.state).toMatchObject({ v: 1, caption: '', nodes, edges, highlight: { nodes, edges, style: 'plain' }, focus: 'c:ZZ000503' });
  });

  it('a greeting has only an answer card, with no Cypher block, highlights or tools', async () => {
    const out = await greeting();
    const step = agentStep(out, engine);
    expect(kinds(step.ui.components)).toEqual(['answer']);
    expect(step.ui.components[0]).toMatchObject({ text: GREETING, measure_text: null });
    expect(step.ui.source.tools).toEqual([]);
    expect(step.ui.sync).toEqual({ highlight: { nodes: [], edges: [] }, glow: [], focus: null });
    expect(() => parseUiPayload(step.ui)).not.toThrow();
  });
});

// Design sec 4, word for word, but for one Orbit ruling: FX0 MUST-2 (19 Nov) says the With AI replays are "worked examples", never
// "recorded examples" (chat/workedExamples.test.ts reads every strings module), so the design's "The recorded examples and Without AI still
// work." reads "The worked examples and Without AI still work." The design cut the unreachable line short ("..."): it ends as the others do.
// WOA-WORDING (owner #381, WITHOUT-AI-DESIGN sec 4 option B rows 9-19): the other tab is named by its visible label, Trace.
const STILL = 'The worked examples and Trace still work.';
const SWITCHED_OFF = `The AI is switched off right now. ${STILL}`;
const BUSY = 'The AI is busy. Ask again when the countdown ends, or use Trace.';
const BUDGET = `The AI has used its budget for now. ${STILL}`;
const DAILY = 'You have asked 50 questions today, the daily limit. Trace has no limit.';
const SLOW = 'That took too long. Try again, or use Trace.';
const UNREACHABLE = `The AI cannot be reached right now. ${STILL}`;
// OWNER-1065 A: a door that ANSWERED something this page cannot read is not "cannot be reached"; that line is for a door that gave no answer at all
const UNREADABLE = 'The AI sent a reply this page could not read. Try again, or use Trace.';
const PROBLEM = 'The AI had a problem. Try again, or use Trace.';
const STALE = 'This page is out of date. Reload it.';
const RELATE_DOWN = 'Relate stopped in this tab, so live questions are off. The worked examples and Trace still work.';
const TAB_NOT_READY = 'Relate is still loading in this tab. Ask again in a few seconds.';
const VERIFY = 'Verification failed. Ask again to retry.';
const UNFINISHED = 'The AI did not finish this one. Try a shorter question, or use Trace.';
const RELATE_REQUIRED = 'I can only answer data questions after checking the ownership graph on this page with Relate. Try asking about a company or owner, or use Trace.';
/** Every code a question can end on, and its line (design sec 4 table; too_large, aborted and bad_question read as an unfinished one). */
const LINE: Record<AgentErrorCode, string> = {
  verification_failed: VERIFY, unknown_tool: UNFINISHED, bad_args: UNFINISHED,
  upstream_auth: SWITCHED_OFF, rate_limited: BUSY, budget_exhausted: BUDGET, daily_cap: DAILY, upstream_timeout: SLOW, unreachable: UNREACHABLE,
  upstream_error: PROBLEM, stale_client: STALE, turn_ceiling: UNFINISHED, question_ceiling: UNFINISHED, turn_limit: UNFINISHED, no_answer: UNFINISHED,
  bad_sig: SWITCHED_OFF, bad_request: SWITCHED_OFF, door_error: SWITCHED_OFF, closed: SWITCHED_OFF, no_key: SWITCHED_OFF, bad_origin: SWITCHED_OFF,
  not_found: SWITCHED_OFF, bad_response: UNREADABLE, too_large: UNFINISHED, bad_question: UNFINISHED, aborted: UNFINISHED,
  relate_down: RELATE_DOWN, tab_not_ready: TAB_NOT_READY, relate_required: RELATE_REQUIRED,
};

describe('noticeStep: a question that ends without an answer', () => {
  it('every code a question can end on has one notice card with its line, no envelopes, nothing lit and no caption', () => {
    expect(Object.keys(LINE).sort()).toEqual([...DOOR_CODES, 'unreachable', 'bad_response', 'turn_limit', 'bad_question', 'aborted', 'relate_down', 'tab_not_ready', 'relate_required'].sort());
    for (const [code, line] of Object.entries(LINE) as [AgentErrorCode, string][]) {
      const step = noticeStep(code);
      expect([code, noticeText(code)]).toEqual([code, line]);
      expect(step.envelopes).toEqual([]);
      expect(step.source).toBe('agent');
      expect(step.ui).toEqual({
        format: 'ubograph-ui/1', source: { kind: 'answer', tools: [], digests: [] }, caption: null,
        components: [{ kind: 'notice', key: 'c0', title: uiText.titles.notice, refs: { nodes: [], edges: [] }, truncated: false, level: code === 'relate_required' ? 'refused' : 'info', code, text: line }],
        sync: { highlight: { nodes: [], edges: [] }, glow: [], focus: null }, mascot: null,
      });
      expect(step.state).toMatchObject({ v: 1, caption: '', nodes: [], edges: [], focus: null });
      expect(() => parseUiPayload(step.ui)).not.toThrow();
    }
  });

  it('typed Cypher and a card\'s command are never sent to the AI: each has its own line, and neither claims Without AI runs typed Cypher', () => {
    expect(noticeText('cypher')).toBe('Typed Cypher is not sent to the AI. Trace shows the fixed Cypher query for each question.');
    // Orbit (19 Nov, call 3): no claim before it is true; "every step" comes back only with WOA-STORY
    for (const [k, v] of Object.entries(NOTICE)) expect(v, k).not.toMatch(/\bevery\s+step\b/i);
    expect(noticeText('command')).toBe('That is not sent to the AI. Ask it in plain words, or use Trace.');
    for (const code of ['cypher', 'command'] as const) {
      expect(noticeStep(code).ui.components).toEqual([expect.objectContaining({ kind: 'notice', level: 'info', code, text: noticeText(code) })]);
      expect(noticeText(code)).not.toMatch(/run it in without ai/i);
      expect(noticeText(code)).not.toMatch(/run it in trace/i);
    }
  });
});

describe('the words (strings.ts)', () => {
  it('tier 2 on rw_memory stays off in plain words while fixed questions still work (B0-7)', () => {
    expect(TIER2_OFF_MEMORY).toBe('This browser holds Relate in memory, so written queries are off here. The fixed questions still work.');
  });
  it('the measure line is the approved Relate line from ui_text.json, and names no model and no product code (owner #1046)', () => {
    expect(RELATE_LINE).toBe('Relate runs the queries, right in your browser.');
  });
  it('the notice lines are the design\'s, with the worked examples ruling; the daily one names the allowance\'s own cap', () => {
    expect(NOTICE).toEqual({
      verification: VERIFY,
      switchedOff: SWITCHED_OFF, busy: BUSY, budget: BUDGET, dailyCap: DAILY, timeout: SLOW, unreachable: UNREACHABLE, unreadable: UNREADABLE, problem: PROBLEM, stale: STALE,
      unfinished: UNFINISHED, cypher: noticeText('cypher'), command: noticeText('command'), relateDown: RELATE_DOWN, tabNotReady: TAB_NOT_READY, relateRequired: RELATE_REQUIRED,
    });
    for (const line of Object.values(NOTICE)) expect(line).not.toMatch(/recorded|\u2014/i);
  });
});
