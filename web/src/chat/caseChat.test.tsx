// The chat's side of a saved case (owner #692): a free-text chat is published to the Save case bridge, and a chat that a saved case hands back
// is put on screen as it was, with its newest answer lit on the graph. A plain panel starts empty.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFixtureBackend } from '../backend/fixture';
import type { ExploreStep } from '../backend/types';
import { caseBridge } from '../savecase/bridge';
import { rig, type Rig } from './testrig';

let current: Rig | null = null;
beforeEach(() => { caseBridge.reset(); });
afterEach(async () => { await current?.dispose(); current = null; caseBridge.reset(); });
const roles = (r: Rig) => r.turns().map((t) => t.getAttribute('data-role'));

async function askFree(r: Rig, q = 'Who controls Brindle Mill Foods Ltd?') {
  await r.type(q);
  await r.press('send');
  await r.advance(1000);
}

describe('publishing the chat', () => {
  it('after a free-text answer the bridge holds the question and the answer, without ids', async () => {
    current = await rig();
    await askFree(current);
    const live = caseBridge.liveChat()!;
    expect(live.map((t) => t.role)).toEqual(['user', 'answer']);
    expect(live[0]).toEqual({ role: 'user', text: 'Who controls Brindle Mill Foods Ltd?' });
    expect(live.every((t) => !('id' in t))).toBe(true);
  });
  it('nothing is published while the thread is empty, and a notice is left out', async () => {
    current = await rig();
    expect(caseBridge.liveChat()).toBeNull();
    await current.type('MATCH (n) RETURN n LIMIT 1');
    await current.press('send');
    await current.advance(10);
    expect((caseBridge.liveChat() ?? []).every((t) => t.role === 'user' || t.role === 'answer')).toBe(true);
  });
});

describe('opening a case with a chat', () => {
  it('puts the chat back as it was and lights its newest answer on the graph, asking the backend nothing', async () => {
    current = await rig();
    await askFree(current);
    const chat = structuredClone(caseBridge.liveChat()!);
    await current.dispose();
    caseBridge.reset();

    current = await rig();
    expect(roles(current)).toEqual([]);
    await current.act(() => { caseBridge.request({ v: 1, d: 'demo', w: { s: '1k' } }, 'text', chat); });
    expect(roles(current)).toEqual(['user', 'answer']);
    expect(current.turns()[0]!.text).toContain('Who controls Brindle Mill Foods Ltd?');
    expect(current.explore).not.toHaveBeenCalled();
    expect(current.graph.applied().some((s) => s.highlight.nodes.length > 0)).toBe(true);
    expect(caseBridge.pendingChat('demo')).toBeNull();
  });
  it('a chat that comes back replaces the one on screen, and the next question adds to it', async () => {
    current = await rig();
    await askFree(current);
    const chat = structuredClone(caseBridge.liveChat()!);
    await askFree(current, 'Who controls Brindle Mill Foods Ltd?');
    expect(roles(current)).toHaveLength(4);
    await current.act(() => { caseBridge.request({ v: 1, d: 'demo' }, 'text', chat); });
    expect(roles(current)).toEqual(['user', 'answer']);
    await askFree(current);
    expect(roles(current)).toEqual(['user', 'answer', 'user', 'answer']);
  });
  it('a case with no chat leaves the chat on screen alone, and a plain panel is empty', async () => {
    current = await rig();
    await askFree(current);
    await current.act(() => { caseBridge.request({ v: 1, d: 'demo', w: { s: '1k' } }, 'text'); });
    expect(roles(current)).toEqual(['user', 'answer']);
  });
});


it('a reply still on its way when the case clears cannot replace the new case', async () => {
  const fixture = createFixtureBackend();
  const answer = await fixture.explore({ text: 'Who controls Brindle Mill Foods Ltd?' });
  let finish!: (step: ExploreStep) => void;
  const pending = new Promise<ExploreStep>((resolve) => { finish = resolve; });
  current = await rig({ backend: { ...fixture, explore: () => pending } });
  await current.type('Who controls Brindle Mill Foods Ltd?');
  await current.press('send');
  expect(roles(current)).toEqual(['user']);
  await current.act(() => { caseBridge.startNewChat(false); });
  expect(roles(current)).toEqual([]);
  finish(answer);
  await current.advance(1500);
  expect(roles(current)).toEqual([]);
  expect(current.graph.applied().at(-1)!.highlight).toEqual({ nodes: [], edges: [] });
});
