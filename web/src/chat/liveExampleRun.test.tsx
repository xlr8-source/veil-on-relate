// S9 (R1-DESIGN-1202): an example the page runs live (runExample) may answer with no Relate time: the page answered. The chat shows that answer,
// never asks backend.replay for the id (there is no such replay), and says nothing of Relate. With a Relate time the answer carries the proof
// the headless check reads: data-relate-run (the example's id) and a whole-number data-relate-ms.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h } from 'preact';
import { createFixtureBackend } from '../backend/fixture';
import { S } from './strings';
import { rig, type Rig } from './testrig';

vi.mock('../graph/GraphPanel', () => ({ GraphPanel: () => h('div', { 'data-testid': 'graph-panel' }) }));

let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; });

const fixture = createFixtureBackend();
const LIVE = { id: 'live-top-owners', question: 'Who holds the most companies?' };
const index = { items: [LIVE] };
async function play(relate: { ms: number; label?: string } | null) {
  const { ui } = await fixture.replay('fixture-owners-1');
  const runExample = vi.fn(async () => ({ ui, relate }));
  const r = (current = await rig({ props: { examplesOnly: true, exampleIndex: index, runExample } }));
  const replay = vi.spyOn(r.backend, 'replay');
  r.root.byAttr('data-chat', 'chip')[0]!.click();
  await r.advance(5000);
  const answer = r.turns().find((t) => t.getAttribute('data-role') === 'answer');
  return { r, runExample, replay, answer };
}

describe('a live example in the chat', () => {
  it('the page answered (relate null): its answer shows, no replay is asked, and no Relate words or time', async () => {
    const { r, runExample, replay, answer } = await play(null);
    expect(runExample).toHaveBeenCalledWith(LIVE);
    expect(replay).not.toHaveBeenCalled();
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(answer!.byAttr('data-chat', 'example')[0]!.text).toBe(S.exampleKicker);
    expect(answer!.byClass('gu-relate')).toHaveLength(0);
    expect(answer!.getAttribute('data-relate-run')).toBeNull();
    expect(answer!.getAttribute('data-relate-ms')).toBeNull();
    expect(answer!.text).not.toMatch(/Relate ran|ran by Relate/i);
  });
  it('Relate ran it: the ran-by line shows and the answer carries data-relate-run and a whole-number data-relate-ms', async () => {
    const { replay, answer } = await play({ ms: 12.4, label: 'Relate ran this in your tab in 12 ms.' });
    expect(replay).not.toHaveBeenCalled();
    expect(answer!.byClass('gu-relate')[0]!.text).toBe('Relate ran this in your tab in 12 ms.');
    expect(answer!.getAttribute('data-relate-run')).toBe('live-top-owners');
    expect(answer!.getAttribute('data-relate-ms')).toBe('12');
  });
});
