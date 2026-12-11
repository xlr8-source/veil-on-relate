// The Ask answer carries its composed view (D-42, the any-company rule): the model's bound `present` view when it gave one, otherwise the default
// view of the results, so a question about any company draws a designed answer and not the plain table. A greeting has nothing read, so no view.
import { renderToString } from 'preact-render-to-string';
import { h } from 'preact';
import { describe, expect, it } from 'vitest';
import { createActionHub } from '../genui/actions';
import { GenUiPayload } from '../genui/render';
import { createPageEngine } from '../relate/pageEngine';
import { agentStep } from './answer';
import { runQuestion, type Outcome } from './loop';
import { FIXTURE, fixtureRelateEngine, scriptedClient, turn } from './testkit';
import { runTool } from './tools';

type Answered = Extract<Outcome, { kind: 'answered' }>;
const engine = createPageEngine(FIXTURE);
async function answered(name: string, input: Record<string, unknown>): Promise<Answered> {
  const run = await runTool(engine, name, input);
  const results = run.ok && run.result && !Array.isArray(run.result) ? [run.result] : [];
  return { kind: 'answered', text: 'The model wrote this raw text.', results, tools: [run], spent_micro: 1, turns: 2 };
}

describe('agentStep carries the composed view', () => {
  it('with no present: the default view of the results, and the model\'s raw text is not what is drawn', async () => {
    const step = await agentStep(await answered('owners_of', { id: 'c:ZZ000501' }), { ranBy: 'page' });
    expect(step.view?.blocks.length).toBeGreaterThan(0);
    expect(step.view?.lead).not.toContain('raw text');
    const html = renderToString(h(GenUiPayload as never, { payload: step.ui, view: step.view, hub: createActionHub({ graph: null, base: step.ui.sync }), applySync: false } as never));
    expect(html).toContain('data-genui="composed"');
    expect(html).not.toContain('raw text');
    expect(html).not.toContain('data-kind="answer"');
    expect(html).not.toContain('data-kind="table"');
    expect(html).toContain('data-kind="cypher_block"');
  });
  it('a view the loop bound wins over the default one', async () => {
    const out = await answered('owners_of', { id: 'c:ZZ000501' });
    const view = { lead: 'Bound by the model.', blocks: [], footer: null, lit: { nodes: [], edges: [] } };
    expect((await agentStep({ ...out, view }, { ranBy: 'page' })).view).toBe(view);
  });
  it('keeps the verified prose visible when the question explicitly asks for text', async () => {
    const text = 'The recorded ownership paths are shown with their stakes.';
    const engine = fixtureRelateEngine();
    const client = scriptedClient([
      { ok: true, turn: turn([{ type: 'tool_use', id: 'read', name: 'owners_of', input: { id: 'c:ZZ000501' } }], 'tool_use', 1, 's1') },
      { ok: true, turn: turn([{ type: 'text', text }], 'end_turn', 2, 's2') },
    ]);
    const out = await runQuestion('In text, what can we observe about this company?', { engine, client });
    if (out.kind !== 'answered') throw new Error(out.code);
    const step = agentStep(out, engine);
    expect(step.view?.lead ?? step.ui.components.find((c) => c.kind === 'answer')?.text).toBe(text);
  });

  it('nothing read: no view, and the plain cards stay (a greeting)', async () => {
    const step = await agentStep({ kind: 'answered', text: 'Hi', results: [], tools: [], spent_micro: 1, turns: 1 }, { ranBy: 'page' });
    expect(step.view).toBeUndefined();
  });
});
