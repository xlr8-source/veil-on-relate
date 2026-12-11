// The words of the Without-AI panel. They live in contracts/ui_text.json (relate.panel); this file only names them and picks the right one
// for the door. The rule (T6, G18): "Relate ran it" and a time show only when the engine that answered is Relate (ranBy relate_*) AND the
// time came from that run. The page engine (fixture and unknown doors) says the page worked it out, with no time.
import uiText from '../../../contracts/ui_text.json';
import type { RanBy } from './engine';

const W = uiText.relate.panel;

export const S = {
  pickerLabel: W.picker_label,
  picker: W.picker as Record<string, string>,
  formLabel: W.form_label,
  placeholder: W.company_placeholder,
  noMatch: W.no_match,
  matches: W.matches,
  oneMatch: W.one_match,
  fewer: W.layers_fewer,
  more: W.layers_more,
  answerLabel: W.answer_label,
  empty: W.empty,
  loading: W.loading,
  moreRows: W.more,
  allLit: W.all_lit,
  listStops: W.list_stops,
} as const;

export const fillIn = (s: string, vars: Record<string, string | number>): string => s.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? ''));

const isRelate = (r: RanBy): r is 'relate_local' | 'relate_tab' => r === 'relate_local' || r === 'relate_tab';

/**
 * The words of the panel's header (MODE-PANELS), per door: a label and one line. "Fixed queries" on the page's door (WOA-WORDING, owner
 * #381: no visible "No AI"); "Relate only" only on a door where Relate runs the query. pages/explore/modeHead.ts picks them (the one
 * function of mode, agent and ranBy); nothing here is drawn as is.
 */
export const RELATE_HEAD: Record<RanBy, { label: string; line: string }> = W.mode_line;

/** The action button: "Run in Relate" only where Relate runs the question. */
export const runLabel = (r: RanBy): string => (isRelate(r) ? W.run.relate : W.run.page);

/** Who answered one result. A Relate door with no time from the run (an error, a refusal) says nothing rather than guess. */
export function ranByLine(r: RanBy, ms: number | null): string | null {
  if (r === 'page') return W.ran_by.page;
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  // Orbit (guard review S-1): a tab time that rounds to 0 says "under 1 ms" (ran_by_under_1ms; graph/runLine.ts msText is the rule for the lines under the graph); "in 0 ms" reads as a made-up time
  return r === 'relate_tab' && Math.round(ms) === 0 ? W.ran_by_under_1ms.relate_tab : fillIn(W.ran_by[r], { ms: Math.round(ms) });
}

/**
 * The line over the Cypher: on the page engine the query is shown, never run. WOA-WORDING reconcile (Orbit): words follow the actual
 * state, so "run by Relate" (and where) is said only for an answer Relate ran, with the same proof as the run line (ranByLine): a Relate door
 * AND a time from that run. Before a run, or on a Relate failure (no time), the bar names the query for Relate and claims no run.
 */
export const cypherNote = (r: RanBy, ms: number | null = null): string =>
  !isRelate(r) ? W.cypher_note.page : relateTime(r, ms) ? W.cypher_note.ran[r] : W.cypher_note.relate;

/** True when this result may carry a Relate time (used for the Cypher bar's "run by Relate" title, cypherNote above). */
export const relateTime = (r: RanBy, ms: number | null): { ms: number } | null =>
  isRelate(r) && typeof ms === 'number' && Number.isFinite(ms) ? { ms: Math.round(ms) } : null;
