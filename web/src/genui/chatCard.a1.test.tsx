import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { agentStep } from '../agent/answer';
import { runQuestion } from '../agent/loop';
import { fixtureRelateEngine, scriptedClient, turn } from '../agent/testkit';
import type { ContentBlock } from '../agent/contract';
import { readChat } from '../savecase/chat';
import { createActionHub } from './actions';
import { GenUiPayload } from './render';
import { graphDouble, installDom, mount, tick } from './testdom';

async function cardFor(name: string, input: Record<string, unknown>, spec: object) {
  const engine = fixtureRelateEngine();
  const use = (id: string, name: string, input: object): ContentBlock => ({ type: 'tool_use', id, name, input });
  const client = scriptedClient([
    { ok: true, turn: turn([use('read', name, input)], 'tool_use', 1, 's1') },
    { ok: true, turn: turn([use('card', 'present', { spec: JSON.stringify(spec) })], 'tool_use', 2, 's2') },
  ]);
  const out = await runQuestion('show me the company links', { engine, client });
  if (out.kind !== 'answered' || !out.view) throw new Error('the scripted card did not bind');
  return agentStep(out, engine);
}

describe('A1 card and graph sync', () => {
  it('lights the graph for a company named in an accepted card lead', async () => {
    const step = await cardFor('find_anyone', { q: 'Hollow Oak Group Ltd' }, {
      v: 1, lead: { t: '{0} is in the graph.', s: ['r1.1.name'] },
    });
    expect(step.ui.sync.highlight.nodes).toContain('c:ZZ000502');
    expect(step.state.highlight.nodes).toContain('c:ZZ000502');
  });

  it('makes the named company in a composed ownership table a keyboard-operable graph target', async () => {
    const step = await cardFor('owners_of', { id: 'c:ZZ000501', max_depth: 1 }, {
      v: 1, lead: { t: 'Here are the ownership paths.', s: [] },
      blocks: [{ k: 'table', r: 'r1', cols: ['who', 'stake'] }],
    });
    const restoreDom = installDom();
    try {
      const graph = graphDouble();
      const hub = createActionHub({ graph, base: step.ui.sync });
      const root = await mount(<GenUiPayload payload={step.ui} hub={hub} view={step.view} applySync={false} />);
      const table = root.byTag('table')[0]!;
      expect(table.text).toContain('Hollow Oak Group Ltd');
      const button = table.byAttr('data-node', 'c:ZZ000502')[0];
      expect(button?.localName).toBe('button');
      expect(button?.text).toBe('Hollow Oak Group Ltd');
      expect(table.byTag('button').map((target) => target.text)).toEqual(['Hollow Oak Group Ltd', 'Omar K.']);

      const path = { nodes: ['c:ZZ000502', 'c:ZZ000501'], edges: ['r:503'] };
      button!.fire('focus', {}, false);
      expect(graph.applied().at(-1)?.highlight).toEqual(path);
      button!.fire('blur', {}, false);
      await tick();
      expect(graph.applied().at(-1)?.highlight).toEqual(step.ui.sync.highlight);

      button!.click();
      expect(hub.standing().highlight).toEqual(path);
      expect(graph.applied().at(-1)?.highlight).toEqual(path);
    } finally {
      restoreDom();
    }
  });

  it('keeps the text of ownership tables in previously saved answers', async () => {
    const { ui } = await cardFor('owners_of', { id: 'c:ZZ000501', max_depth: 1 }, {
      v: 1, lead: { t: 'Here are the ownership paths.', s: [] },
    });
    const [saved] = readChat([{
      role: 'answer', ui, caption: null, relate: null,
      view: {
        lead: 'Here are the ownership paths.', footer: null, lit: { nodes: [], edges: [] },
        blocks: [{ k: 'table', cols: ['Who', 'Own stake'], rows: [{ cells: ['Hollow Oak Group Ltd', '75 percent or more'] }], note: null }],
      },
    }]) ?? [];
    if (saved?.role !== 'answer') throw new Error('the saved answer did not reopen');
    const hub = createActionHub({ graph: null, base: saved.ui.sync });
    const html = renderToString(<GenUiPayload payload={saved.ui} hub={hub} view={saved.view} applySync={false} />);
    expect(html).toContain('<td>Hollow Oak Group Ltd</td><td>75 percent or more</td>');
  });
});
