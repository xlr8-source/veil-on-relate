// OWNER-1065 B (owner #1065): "ai is unreachable and showed 15 question examples, those should've been suggested". The worked examples were offered only where no AI is
// connected (examplesOnly), so an AI-on door showed them only after it failed. On the demo store the AI-on door now offers them from the start: the same chips (a pick plays the
// example, nothing is asked of the AI), folded to two and "More" after the first answer, and the recorded answers under them. A door with no example index (a store that is
// not the demo) and a chat over the visitor's own file keep the try-asking chips: the demo's questions are not about their data.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from 'preact';
import { createKeyStore } from '../agent/keyStore';
import { createFixtureBackend, DEMO_EXAMPLES } from '../backend/fixture';
import { isRecordedExample, RECORDED_INDEX, runRecordedExample } from '../pages/explore/recordedExamples';
import { withLiveExamples } from '../pages/explore/liveExamples';
import { caseBridge } from '../savecase/bridge';
import { S } from './strings';
import { rig, type Rig } from './testrig';

vi.mock('../graph/GraphPanel', () => ({ GraphPanel: () => h('div', { 'data-testid': 'graph-panel' }) }));

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

const demo = createFixtureBackend({ dataset: 'demo', loadDemo: async () => ({ nodes: [], edges: [], layout: {} }) });
const INDEX = withLiveExamples(DEMO_EXAMPLES)!;
let current: Rig | null = null;
beforeEach(() => { vi.stubGlobal('sessionStorage', new MemStorage()); createKeyStore(); caseBridge.reset(); });
afterEach(async () => { await current?.dispose(); current = null; vi.unstubAllGlobals(); caseBridge.reset(); });

// the page's own wiring on the demo with the AI on: the example index, the recorded answers and the hook that answers a recorded one from its record
const open = async (props: Record<string, unknown> = {}) => (current = await rig({
  backend: demo,
  props: {
    examplesOnly: false, exampleIndex: INDEX, recorded: RECORDED_INDEX,
    runExample: (item: { id: string; question: string }) => (isRecordedExample(item) ? runRecordedExample(item) : Promise.resolve(undefined)),
    ...props,
  },
}));
const chips = (r: Rig) => r.root.byAttr('data-chat', 'chip');
const labelOf = (r: Rig) => r.root.byClass('chat-chips-label')[0]?.text;
// the refused example (the demo index's last): the fixture backend replays it with no module load, so a pick answers inside the fake clock
const PLAYABLE = INDEX.items.at(-1)!.question;

describe('the AI-on door on the demo store offers the worked examples before any question', () => {
  it('the chip group is "Worked examples" and holds the example index in order: no "Try asking" chip', async () => {
    const r = await open();
    expect(labelOf(r)).toBe(S.examplesLabel);
    expect(r.root.byClass('chat-chips')[0]!.getAttribute('aria-label')).toBe(S.examplesLabel);
    expect(chips(r).map((c) => c.text)).toEqual(INDEX.items.map((i) => i.question));
    expect(chips(r).map((c) => c.text)).not.toContain('Top 100');
  });

  it('the recorded answers are in the thread under the welcome, as on the no-key door', async () => {
    const r = await open();
    expect(r.root.byAttr('data-chat', 'recorded')).toHaveLength(1);
    expect(r.root.byAttr('data-chat', 'recorded-row')).toHaveLength(RECORDED_INDEX.length);
  });

  it('the field is still there: the AI is on, so a typed question is asked of it', async () => {
    const r = await open();
    expect(r.field()).toBeTruthy();
    await r.type('Who controls Brindle Mill Foods Ltd?');
    await r.press('send');
    await r.advance(700);
    expect(r.explore).toHaveBeenCalledTimes(1);
  });

  it('a chip plays the worked example: the example question is the visitor turn, the AI is never asked', async () => {
    const r = await open();
    chips(r).find((c) => c.text === PLAYABLE)!.click();
    await r.advance(700);
    expect(r.explore).not.toHaveBeenCalled();
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(r.turns()[0]!.text).toContain(PLAYABLE);
  });

  it('after the first answer the chips fold to two and "More", and More opens the rest (the same fold as the no-key door)', async () => {
    const r = await open();
    chips(r).find((c) => c.text === PLAYABLE)!.click();
    await r.advance(700);
    const shown = () => chips(r);
    expect(shown().map((c) => c.text)).toEqual(INDEX.items.slice(0, 2).map((i) => i.question));
    expect(shown()).toHaveLength(2);
    const more = r.root.byAttr('data-chat', 'chips-more')[0]!;
    expect(more.text).toBe(S.moreChips);
    more.click();
    await r.advance(0);
    expect(shown()).toHaveLength(INDEX.items.length);
    expect(r.root.byAttr('data-chat', 'chips-more')[0]!.text).toBe(S.fewerChips);
  });

  // REVIEW-1205-G O2 (Orbit 6 Dec): the recorded list is the welcome's, not the thread's. After the first question the examples stay reachable as the chips and More under the answer,
  // not as a list under every answer.
  it('after the first question the recorded list is gone from the thread, on a live answer and on a played example alike; the chips and More remain', async () => {
    const r = await open();
    expect(r.root.byAttr('data-chat', 'recorded-row')).toHaveLength(RECORDED_INDEX.length);
    await r.type('Who controls Brindle Mill Foods Ltd?');
    await r.press('send');
    await r.advance(700);
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(r.root.byAttr('data-chat', 'recorded')).toHaveLength(0);
    r.root.byAttr('data-chat', 'chips-more')[0]!.click();   // More opens the rest of the chips: the examples stay reachable
    await r.advance(0);
    chips(r).find((c) => c.text === PLAYABLE)!.click();
    await r.advance(700);
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer', 'user', 'answer']);
    expect(r.root.byAttr('data-chat', 'recorded')).toHaveLength(0);
  });

  it('a recorded answer plays from the record with the AI on, and a case that names one opens (it is not stale)', async () => {
    // FIX-1075 P2b: a case address saved before the re-record names Harrow Wood Labs Ltd by its old id, and it still opens that example
    caseBridge.request({ v: 1, d: 'demo', x: 'recorded-q158' }, 'case-address', null);
    const r = await open();
    await r.advance(700);
    expect(caseBridge.notice()).toBeNull();
    expect(r.explore).not.toHaveBeenCalled();
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(r.turns()[0]!.text).toContain('Harrow Wood Labs Ltd');
  });
});

describe('where the demo questions are not about the data, the try-asking chips stay', () => {
  it('no example index (a store that is not the demo): "Try asking", and no recorded list', async () => {
    const r = await open({ exampleIndex: undefined, recorded: undefined });
    expect(labelOf(r)).toBe(S.tryAsking);
    expect(chips(r).length).toBeGreaterThan(0);
    expect(chips(r).map((c) => c.text)).not.toContain(INDEX.items[0]!.question);
    expect(r.root.byAttr('data-chat', 'recorded')).toHaveLength(0);
  });

  it('a chat over the visitor\'s own file (detached): "Try asking" and no recorded list, whatever index the page hands it', async () => {
    const r = await open({ detached: true });
    expect(labelOf(r)).toBe(S.tryAsking);
    expect(r.root.byAttr('data-chat', 'recorded')).toHaveLength(0);
  });

  it('no AI (examplesOnly) is unchanged: the same chips and the recorded list', async () => {
    const r = await open({ examplesOnly: true });
    expect(labelOf(r)).toBe(S.examplesLabel);
    expect(chips(r).map((c) => c.text)).toEqual(INDEX.items.map((i) => i.question));
    expect(r.root.byAttr('data-chat', 'recorded-row')).toHaveLength(RECORDED_INDEX.length);
  });
});
