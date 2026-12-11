// S9 (R1-DESIGN-1202): three more Ask examples, answered live in the tab by the Without AI engine's whole-graph questions (wholeTab.ts).
// Truth rule (R4): the answer carries Relate's time and words only when Relate ran it in this tab (ranBy relate_tab) with a real ms. Otherwise
// the page answered, and its answer shows with the page's own words. It never returns null, so the chat never asks backend.replay for these ids.
import uiText from '../../../../contracts/ui_text.json';
import type { ReplayIndex, ReplayIndexItem } from '../../backend/types';
import type { UiPayload } from '../../contracts/ui';
import type { RelateEngine, TemplateArgs } from '../../relate/engine';
import { ranByLine } from '../../relate/strings';

export interface LiveExample { id: `live-${string}`; question: string; whole: 'top_owners' | 'loops_anywhere' | 'held_outside_uk'; args: TemplateArgs }

const Q = uiText.explore.live_examples;
export const LIVE_EXAMPLES: readonly LiveExample[] = [
  { id: 'live-top-owners', question: Q.top_owners, whole: 'top_owners', args: {} },
  { id: 'live-loops', question: Q.loops_anywhere, whole: 'loops_anywhere', args: {} },
  { id: 'live-outside', question: Q.held_outside_uk, whole: 'held_outside_uk', args: {} },
];

const byId = (id: string) => LIVE_EXAMPLES.find((e) => e.id === id);
export const isLiveExample = (item: ReplayIndexItem): boolean => byId(item.id) !== undefined;

/** The demo index with the live examples after the owners example (the first) and before the rest (the refused one). */
export function withLiveExamples(index: ReplayIndex | undefined): ReplayIndex | undefined {
  if (!index) return undefined;
  const [first, ...rest] = index.items;
  const live = LIVE_EXAMPLES.map(({ id, question }) => ({ id, question }));
  return { items: first ? [first, ...live, ...rest] : live };
}

export async function runLiveExample(item: ReplayIndexItem, whole: NonNullable<RelateEngine['whole']>): Promise<{ ui: UiPayload; relate: { ms: number; label?: string } | null }> {
  const example = byId(item.id);
  if (!example) throw new Error(`no live example ${item.id}`);
  const r = await whole(example.whole, example.args);
  const ran = r.ranBy === 'relate_tab' && typeof r.ms === 'number' && Number.isFinite(r.ms);
  return { ui: r.ui, relate: ran ? { ms: r.ms!, label: ranByLine('relate_tab', r.ms) ?? undefined } : null };
}
