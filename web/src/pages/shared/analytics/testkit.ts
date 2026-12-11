// Test helper for the page tests (never imported by the app): every analytic card on a page carries exactly one Run on Relate element.
// A card is any element marked `data-block="<id>"` (BlockFrame draws it). Works on the string a page renders to.
import { expect } from 'vitest';

/** How many `[data-run-on-relate]` markers sit inside each `[data-block]` card, by card id, in page order. */
export function countRunOnRelate(html: string): Record<string, number> {
  const starts = [...html.matchAll(/\sdata-block="([^"]+)"/g)].map((m) => ({ id: m[1]!, at: m.index! }));
  const out: Record<string, number> = {};
  starts.forEach((s, i) => {
    const chunk = html.slice(s.at, starts[i + 1]?.at ?? html.length);
    out[s.id] = (chunk.match(/\sdata-run-on-relate(?=[\s=/>])/g) ?? []).length;
  });
  return out;
}

/** Fails unless the page has exactly the named cards, each with exactly one Run on Relate element. */
export function expectOneRunOnRelatePerCard(html: string, ids: string[]): void {
  const found = countRunOnRelate(html);
  expect(Object.keys(found), 'the cards on the page').toEqual(ids);
  for (const id of ids) expect(found[id], `Run on Relate elements in card "${id}"`).toBe(1);
}
