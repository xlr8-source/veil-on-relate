// S9 (R1-DESIGN-1202): three more Ask examples that Relate answers live in the tab. Relate words only with ranBy relate_tab and a real ms (R4).
import { describe, expect, it, vi } from 'vitest';
import type { ReplayIndex } from '../../backend/types';
import type { UiPayload } from '../../contracts/ui';
import type { RanBy, WholeResult } from '../../relate/engine';
import { ranByLine } from '../../relate/strings';
import demoReplays from '../../fixtures/demo-replays.json';
import { isLiveExample, LIVE_EXAMPLES, runLiveExample, withLiveExamples } from './liveExamples';

const ui = { format: 'ubograph-ui/1', caption: 'x', components: [] } as unknown as UiPayload;
const answer = (ranBy: RanBy, ms: number | null): WholeResult => ({ template: 'top_owners', args: {}, ui, ranBy, ms, total: 3, scope: '' });
const top = LIVE_EXAMPLES.find((e) => e.id === 'live-top-owners')!;

describe('the three live examples', () => {
  it('are the top owners, loops anywhere and held outside the UK questions, with no arguments', () => {
    expect(LIVE_EXAMPLES.map((e) => [e.id, e.question, e.whole, e.args])).toEqual([
      ['live-top-owners', 'Who holds the most companies?', 'top_owners', {}],
      ['live-loops', 'Are there ownership loops anywhere?', 'loops_anywhere', {}],
      ['live-outside', 'Which companies are held from outside the UK?', 'held_outside_uk', {}],
    ]);
  });
  it('isLiveExample knows them by id and not the recorded ones', () => {
    expect(LIVE_EXAMPLES.every((e) => isLiveExample({ id: e.id, question: e.question }))).toBe(true);
    expect(demoReplays.items.some(isLiveExample)).toBe(false);
  });
});

describe('withLiveExamples', () => {
  it('inserts the three after the owners example and before the refused one', () => {
    const out = withLiveExamples(demoReplays)!;
    expect(out.items.map((i) => i.id)).toEqual(['demo-owners-1', 'live-top-owners', 'live-loops', 'live-outside', 'fixture-refused-1']);
    expect(out.items.slice(1, 4).map((i) => i.question)).toEqual(LIVE_EXAMPLES.map((e) => e.question));
  });
  it('leaves the index it was given unchanged', () => {
    const index: ReplayIndex = { items: [...demoReplays.items] };
    withLiveExamples(index);
    expect(index.items).toEqual(demoReplays.items);
  });
  it('undefined stays undefined (a door with no demo examples gets none)', () => {
    expect(withLiveExamples(undefined)).toBeUndefined();
  });
});

describe('runLiveExample', () => {
  it('asks the whole-graph question of the engine with its own arguments', async () => {
    const whole = vi.fn(async () => answer('relate_tab', 12));
    await runLiveExample(top, whole);
    expect(whole).toHaveBeenCalledWith('top_owners', {});
  });
  it('relate_tab with ms 12 gives relate.ms 12 and the ran-by line', async () => {
    const out = await runLiveExample(top, async () => answer('relate_tab', 12));
    expect(out.ui).toBe(ui);
    expect(out.relate).toEqual({ ms: 12, label: ranByLine('relate_tab', 12) });
    expect(out.relate!.label).toMatch(/Relate/);
  });
  it('the page answered: relate is null and the page answer is shown', async () => {
    const out = await runLiveExample(top, async () => answer('page', null));
    expect(out).toEqual({ ui, relate: null });
  });
  it('relate_tab with no time (a failed read) claims no Relate run', async () => {
    const out = await runLiveExample(top, async () => answer('relate_tab', null));
    expect(out).toEqual({ ui, relate: null });
  });
  it('a door with a local Relate is not the tab: no tab words', async () => {
    const out = await runLiveExample(top, async () => answer('relate_local', 4));
    expect(out.relate).toBeNull();
  });
  it('an item that is not a live example is refused, never sent to the engine', async () => {
    const whole = vi.fn(async () => answer('relate_tab', 1));
    await expect(runLiveExample(demoReplays.items[0]!, whole)).rejects.toThrow();
    expect(whole).not.toHaveBeenCalled();
  });
});
