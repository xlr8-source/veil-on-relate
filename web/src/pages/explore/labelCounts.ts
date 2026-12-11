// 16d: the per-label count chips on Explore. The figures are Relate's own: ONE fixed helper run (counts_nodes, whose text lives in
// core/relate/exec.ts HELPER_TEXTS and is not retyped here) gives one row per label set, and this file adds the rows up by label. The words are the
// ones the page already uses (ui_text agent.whole). A label the data does not hold, the Meta node and labels the page has no word for make no chip.
import uiText from '../../../../contracts/ui_text.json';
import type { JsonObject } from '../../contracts/common';

const W = uiText.agent.whole;

/** The helper that answers it (core/relate/exec.ts HELPER_TEXTS). */
export const COUNTS_HELPER = 'counts_nodes' as const;

/** The labels with a chip, in the order they show, each with the page's own word for it. */
export const COUNT_LABELS: readonly { label: string; word: string }[] = [
  { label: 'Company', word: W.fact.companies },
  { label: 'Person', word: W.fact.people },
  { label: 'Entity', word: W.col.entities },
];

/** The accessible name of the row. */
export const COUNTS_NAME = 'What the demo data holds, by kind';

export interface CountChip { label: string; word: string; count: number }

/** Chips from the rows of counts_nodes (`l`: the labels of a node, `k`: how many such nodes). A row that is not that shape is left out. */
export function chipsFromRows(rows: readonly JsonObject[]): CountChip[] {
  const sums = new Map<string, number>();
  for (const r of rows) {
    const { l, k } = r;
    if (!Array.isArray(l) || typeof k !== 'number' || !Number.isInteger(k) || k < 0) continue;
    for (const name of l) if (typeof name === 'string') sums.set(name, (sums.get(name) ?? 0) + k);
  }
  return COUNT_LABELS.flatMap(({ label, word }) => (sums.has(label) ? [{ label, word, count: sums.get(label)! }] : []));
}
