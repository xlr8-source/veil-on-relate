// The agent's forgiving name search uses the engine's whole-graph name lookup on the page, in the tab and on the local door.
//   1. search the name as given; hits are the answer.
//   2. nothing found: take the noise off (case, . , ' ’ " ( ) ? !, a leading "the", a trailing form word) and search the core again, when it
//      has 3 or more characters.
//   3. still nothing: look for each of up to 4 words of the core (3 or more characters; up to 300 names each, the design said 10, which misses
//      "Eddy Park Health Ltd" for "park") and score every name found against the core by the Dice coefficient of two-letter pieces; 0.4 or more is kept; the best 5 by score, then name, then id are offered (did_you_mean).
import type { RelateEngine, WholeResult } from '../relate/engine';
import { fold, isUnnamedText } from '../relate/search';

/** A name the model may be offered: its id, its kind and the graph's own name for it, never a sub text. */
export interface Hit { id: string; label: string; text: string }

const FORM_WORDS = ['public limited company', 'limited', 'ltd', 'plc', 'llp', 'lp', 'llc', 'inc'];
const NOISE = /[.,'’"()?!]/g;
const MIN_CORE = 3;
const MAX_WORDS = 4;
/** How many names each word may bring in as candidates: a word like "park" is in 12 companies of the 800-node demo (and was in more than 100 of the earlier 5,000-company demo), so 10 would miss the one meant. */
const CANDIDATES = 300;
export const MIN_SCORE = 0.4;
export const MAX_NEAR = 5;

/** A name with the noise off: folded, no . , ' ’ " ( ) ? !, no leading "the", no trailing form word (a name that is only a form word keeps it). */
export function coreOf(name: string): string {
  let s = fold(name.replace(NOISE, ''));
  if (s.startsWith('the ')) s = s.slice(4).trim();
  for (const w of FORM_WORDS) {
    if (s.endsWith(` ${w}`)) { s = s.slice(0, s.length - w.length - 1).trim(); break; }
  }
  return s;
}

const pieces = (s: string): string[] => {
  const out: string[] = [];
  for (let i = 0; i + 1 < s.length; i++) out.push(s.slice(i, i + 2));
  return out;
};

/** The Dice coefficient of the two-letter pieces of two texts: 1 for the same, 0 for none shared. One-letter texts count as their own piece. */
export function dice(a: string, b: string): number {
  if (a === b) return 1;
  const x = pieces(a);
  const y = pieces(b);
  if (x.length === 0 || y.length === 0) return 0;
  const left = new Map<string, number>();
  for (const p of y) left.set(p, (left.get(p) ?? 0) + 1);
  let common = 0;
  for (const p of x) {
    const n = left.get(p) ?? 0;
    if (n > 0) { common++; left.set(p, n - 1); }
  }
  return (2 * common) / (x.length + y.length);
}

/** The hits a whole() find_anyone result names, in its order. */
export function hitsOf(r: WholeResult): Hit[] {
  const out: Hit[] = [];
  for (const c of r.ui.components) {
    if (c.kind !== 'table') continue;
    for (const row of c.rows) {
      const n = row.cells.name;
      if (typeof n === 'object' && n !== null && 'id' in n && 'label' in n && 'text' in n) out.push({ id: n.id, label: n.label, text: n.text });
    }
  }
  return out;
}

/** A single adjacent letter swap, with all other characters unchanged. */
function isTransposition(from: string, to: string): boolean {
  if (from.length !== to.length) return false;
  let i = 0;
  while (i < from.length && from[i] === to[i]) i++;
  return i < from.length - 1 && /^[a-z]{2}$/.test(from.slice(i, i + 2))
    && from[i] === to[i + 1] && from[i + 1] === to[i] && from.slice(i + 2) === to.slice(i + 2);
}

/** Find a name as written, by its core, or by a unique adjacent letter swap. */
export async function findAnyone(engine: RelateEngine, q: string, k: number): Promise<WholeResult> {
  if (typeof engine.whole !== 'function') throw new Error('no whole');
  const search = (text: string, limit: number) => engine.whole!('find_anyone', { q: text, k: limit });
  const first = await search(q, k);
  if (first.total > 0) return first;
  const core = coreOf(q);
  if (core.length < MIN_CORE || isUnnamedText(core)) return first;
  if (core !== fold(q)) {
    const again = await search(core, k);
    if (again.total > 0) return again;
  }
  // Look up unchanged ends and require the candidate's entire name core to match after the swap.
  // Only correct automatically when the bounded candidate reads contain a single match.
  if (core.length < 6) return first;
  const matches = new Map<string, Hit>();
  for (const part of new Set([core.slice(0, 3), core.slice(-3)])) {
    const candidates = await search(part, CANDIDATES);
    if (candidates.total > CANDIDATES) return first;
    for (const hit of hitsOf(candidates)) {
      if (isTransposition(core, coreOf(hit.text))) matches.set(hit.id, hit);
    }
  }
  if (matches.size !== 1) return first;
  const match = [...matches.values()][0]!;
  const corrected = await search(match.text, k);
  return corrected.total === 1 && hitsOf(corrected)[0]?.id === match.id ? corrected : first;
}

/** Step 3 over any search: near names for a name that matched nothing. */
async function near(q: string, search: (word: string, k: number) => Promise<Hit[]>): Promise<Hit[]> {
  if (isUnnamedText(q) || isUnnamedText(coreOf(q))) return []; // the placeholder is not a name: nothing near it to offer
  const core = coreOf(q);
  const words = [...new Set(core.split(' ').filter((w) => [...w].length >= MIN_CORE))].slice(0, MAX_WORDS);
  const seen = new Map<string, Hit>();
  for (const w of words) for (const h of await search(w, CANDIDATES)) if (!seen.has(h.id)) seen.set(h.id, h);
  return [...seen.values()]
    .map((h) => ({ h, score: dice(core, coreOf(h.text)), name: fold(h.text) }))
    .filter((x) => x.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.h.id < b.h.id ? -1 : 1))
    .slice(0, MAX_NEAR)
    .map((x) => x.h);
}

/** Up to 5 companies, people or entities a name may have meant. */
export const didYouMeanAnyone = (engine: RelateEngine, q: string): Promise<Hit[]> =>
  near(q, async (w, k) => (typeof engine.whole === 'function' ? hitsOf(await engine.whole('find_anyone', { q: w, k })) : []));
