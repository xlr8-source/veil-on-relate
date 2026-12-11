// Company search over the page graph, for the Without-AI company field. Companies only: a Person or an Entity is never offered, by name,
// by id or by number (a person is never a search result, D-09). A hit is the chip fields the field needs, nothing more.
import type { GraphData } from '../backend/types';
import type { SearchHit } from './engine';

export const SEARCH_K = 8;

/** Fold case, accents and runs of spaces, so "Café  Noël" and "cafe noel" read the same. */
export const fold = (s: string): string => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * What the graph shows for an entity whose register entry has no published name (scripts/build-data.mjs, analytics.py). It is a placeholder, not
 * a name: no name search offers the entities that carry it, and a search for the text itself gets one plain answer (AI-BRAIN B1 FIX-1).
 */
export const UNNAMED = 'Name not published';
/** True when a search text is the placeholder, in any case, accents or run of spaces. */
export const isUnnamedText = (q: string): boolean => fold(q) === fold(UNNAMED);

export function searchCompanies(data: Pick<GraphData, 'nodes'>, q: string, k: number = SEARCH_K): SearchHit[] {
  const needle = fold(q);
  if (needle === '' || k < 1) return [];
  const scored: { hit: SearchHit; rank: number; name: string }[] = [];
  for (const n of data.nodes) {
    if (n.label !== 'Company') continue;
    const name = fold(n.text);
    const num = n.sub ? fold(n.sub) : '';
    let rank = -1;
    if (num !== '' && num === needle) rank = 0;
    else if (name.startsWith(needle)) rank = 1;
    else if (name.split(' ').some((w) => w.startsWith(needle))) rank = 2;
    else if (name.includes(needle) || (num !== '' && num.includes(needle))) rank = 3;
    if (rank >= 0) scored.push({ hit: { id: n.id, label: 'Company', text: n.text, sub: n.sub }, rank, name });
  }
  scored.sort((a, b) => a.rank - b.rank || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.hit.id < b.hit.id ? -1 : 1));
  return scored.slice(0, k).map((s) => s.hit);
}
