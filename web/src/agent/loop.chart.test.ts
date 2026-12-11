// @vitest-environment node
// OWNER-1039 ADD2 chart: a chart question end to end through the loop, over the real demo store: the model calls breakdown, reads rows (never a node list), and presents a
// bars block the page builds. A scripted model, no network, no spend. Also the repair path: shares asked for a result that cannot give them are refused with the page's words,
// and the second spec stands.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TabRuntime } from '../core/relate/runner';
import type { RelateEngine } from '../relate/engine';
import { createPageEngine } from '../relate/pageEngine';
import { demoGraph, realTab } from '../relate/tabEngine.testutil';
import fixture from './chartQuestions.fixture.json';
import type { ContentBlock, TurnReply } from './contract';
import { runQuestion } from './loop';
import { createSession } from './session';
import { RELATE_LINE } from './strings';
import { scriptedClient, turn } from './testkit';
import type { BoundBlock } from './viewParts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const C01 = fixture.find((q) => q.id === 'C01')!;
let demo: TabRuntime;
beforeAll(async () => { demo = (await realTab({ mode: 'ro_cached' })).rt; });
const engine = (): RelateEngine => ({ ...createPageEngine(demoGraph()), ranBy: 'relate_tab', query: (ref, params) => demo.fixed(ref, params, { lane: 'user' }) });

const use = (id: string, name: string, input: unknown): ContentBlock => ({ type: 'tool_use', id, name, input });
const ok = (content: ContentBlock[], stop: string, spent: number, sig: string): TurnReply => ({ ok: true, turn: turn(content, stop, spent, sig) });
const present = (id: string, spec: object): ContentBlock => use(id, 'present', { spec: JSON.stringify(spec) });
const LEAD = { t: '{0} holds the most companies from outside the UK: {1}.', s: ['r1.1.group', 'r1.1.companies'] };
const toolResults = (client: ReturnType<typeof scriptedClient>, at: number): string => JSON.stringify(client.requests[at]!.messages.at(-1)!.content);

describe('a chart question through the loop', () => {
  it('breakdown, then present with a bars block: the answer is the chart, built from the rows of the real store', async () => {
    const client = scriptedClient([
      ok([use('t1', 'breakdown', { by: 'country' })], 'tool_use', 100, 's1'),
      ok([present('t2', { v: 1, lead: LEAD, blocks: [{ k: 'bars', r: 'r1' }] })], 'tool_use', 200, 's2'),
    ]);
    const out = await runQuestion(C01.question, { engine: engine(), client, session: createSession() });
    expect(out.kind).toBe('answered');
    if (out.kind !== 'answered') return;
    expect(out.turns).toBe(2);
    expect(out.view!.lead).toBe('United States holds the most companies from outside the UK: 42.');
    const bars = out.view!.blocks.find((b): b is Extract<BoundBlock, { k: 'bars' }> => b.k === 'bars')!;
    expect(bars.bars.map((b) => [b.label, b.text])).toEqual(C01.expected_bars.map((b) => [b.label, b.text]));
    expect(out.view!.footer).toBe(RELATE_LINE);
    // what the model read: rows and the one Shares allowed line, no company ids
    const read = toolResults(client, 1);
    expect(read).toContain('Shares allowed: no, one company can count in two groups.');
    expect(read).toContain('United States');
    expect(read).not.toContain('c:ZZ');
  });

  it('shares of a result that cannot give them are refused in the page\'s words, and the repaired spec stands', async () => {
    const client = scriptedClient([
      ok([use('t1', 'breakdown', { by: 'country' })], 'tool_use', 100, 's1'),
      ok([present('t2', { v: 1, lead: LEAD, blocks: [{ k: 'bars', r: 'r1', as: 'share' }] })], 'tool_use', 200, 's2'),
      ok([present('t3', { v: 1, lead: LEAD, blocks: [{ k: 'bars', r: 'r1', top: 5 }] })], 'tool_use', 300, 's3'),
    ]);
    const out = await runQuestion(C01.question, { engine: engine(), client, session: createSession() });
    expect(toolResults(client, 2)).toContain('can count one company in two groups, so its bars are not shares of one whole. Use counts.');
    expect(out.kind).toBe('answered');
    if (out.kind !== 'answered') return;
    const bars = out.view!.blocks.find((b): b is Extract<BoundBlock, { k: 'bars' }> => b.k === 'bars')!;
    expect(bars.mode).toBe('count');
    expect(bars.bars.map((b) => b.label)).toEqual(['United States', 'Germany', 'Luxembourg', 'Cayman Islands', 'Switzerland', 'Others (12 places)']);
    expect(bars.bars.at(-1)!.value).toBe(88 - 42 - 7 - 7 - 5 - 5);
  });

  it('with no read-only Relate in the tab the model gets the page\'s sentence and the answer is not a chart', async () => {
    const page = createPageEngine(demoGraph());
    const client = scriptedClient([
      ok([use('t1', 'breakdown', { by: 'country' })], 'tool_use', 100, 's1'),
      ok([{ type: 'text', text: 'I could not draw a chart here.' }], 'end_turn', 200, 's2'),
    ]);
    await runQuestion(C01.question, { engine: page, client, session: createSession() });
    expect(toolResults(client, 1)).toContain('Charts need the read-only Relate store in this tab.');
  });
});
