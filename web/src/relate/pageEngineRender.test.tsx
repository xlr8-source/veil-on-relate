// G15/G18 truth: the page engine ran no query, so no card it draws may say one ran. Every golden answer is drawn through the same
// GenUiPayload the page uses and the words a reader sees are checked, the Cypher card included.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import demo from '../../../contracts/golden/templates/demo.json';
import hard from '../../../contracts/golden/templates/hard.json';
import graph from '../fixtures/graph.json';
import type { GraphData } from '../backend/types';
import { createActionHub } from '../genui/actions';
import { GenUiPayload } from '../genui/render';
import { FakeElement, graphDouble, installDom, mount, tick } from '../genui/testdom';
import type { UiPayload } from '../contracts/ui';
import { createPageEngine } from './pageEngine';

interface Case { id: string; template: string; args: Record<string, string | number> }
let undo = () => {};
afterEach(() => undo());

const textOf = (e: FakeElement): string => {
  const walk = (n: { childNodes: unknown[] }): string => n.childNodes.map((c) => (c instanceof FakeElement ? walk(c) : (c as { textContent: string }).textContent)).join(' ');
  return walk(e).replace(/\s+/g, ' ').trim();
};

async function draw(ui: UiPayload): Promise<FakeElement> {
  undo = installDom();
  const hub = createActionHub({ graph: graphDouble(), base: ui.sync });
  const root = await mount(h(GenUiPayload as never, { payload: ui, hub, applySync: false } as never));
  await act(async () => { await tick(10); });
  return root;
}

const WORLDS: [string, GraphData, Case[]][] = [
  ['demo', graph as unknown as GraphData, (demo as unknown as { cases: Case[] }).cases],
  ['hard', (hard as unknown as { graph: GraphData }).graph, (hard as unknown as { cases: Case[] }).cases],
];

describe('the page engine never makes a card say a query ran', () => {
  for (const [world, data, cases] of WORLDS) {
    const engine = createPageEngine(data);
    for (const c of cases) {
      it(`${world} ${c.id}: no "ran", no "times", no ms, no Relate on screen; the query is still shown`, async () => {
        const res = await engine.run(c.template, c.args);
        const root = await draw(res.ui);
        const text = textOf(root);
        expect(text, c.id).not.toMatch(/\bran\b|\bruns?\b|\btimes\b|\bms\b|relate/i);
        expect(root.byAttr('data-none').length, 'no "found nothing" line on a card that ran nothing').toBe(0);
        expect(root.byAttr('data-kind', 'cypher_block').length).toBe(1);
        expect(root.byAttr('data-relate').length).toBe(0);
      });
    }
  }
});
