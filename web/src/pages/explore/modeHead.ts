// MODE-PANELS (a): what each Explore panel says at its top. ONE pure function of (mode, health.agent, engine.ranBy, the tab row) computes the
// label and the line of both panels' header (and, Without AI, the tab runtime's status line), so the words always follow the door and are
// never written into a panel. Explore calls it once per panel.
// The truth rule (T6, G18; Orbit 19 Nov, ruling 3; the 18 Nov truth note on STEP3-BUILD):
//  - Without AI: "Relate only" only where Relate runs the query (ranBy relate_local / relate_tab). The page door, and a door not known yet,
//    say "Fixed queries" (WOA-WORDING, owner #381: no visible "No AI").
//  - With AI: a live claim only for a live agent (hosted, or a visitor's own key). Every replay-only build says it shows worked examples, written by hand.
//    A live agent says "Relate runs the queries, right in your browser." (owner #1046, ui_text agent.relate_line); it names no model. The page door keeps that
//    line too, a truth risk named in the OWNER-1039 report: the page's own tools are not Relate's.
// R2 W5b, the tab rows (RELATE-DESIGN sec 2.3; Orbit Q2, Q3), Without AI only: tabHead says what the tab runtime means for the header.
//  - starting (Relate is loading or restarting in this tab, or about to be started by Explore's auto-start): the Relate words, with a status
//    line that says "starting" (never "live"); a Run waits for Relate (tabEngine.ts). So the common path never changes the header after first paint.
//  - ready on the page's own store: the Relate words, no status.
//  - failed, no auto-start here, a Run that waited 10 s, or a store that is not the page's: the page words, with the error line when there is
//    one and "Until Relate is running in this tab, this page answers with its own code." Only this row changes the header after first paint.
// The words live in contracts/ui_text.json (Without AI, relate.panel.mode_line; tab_runtime) and chat/strings.ts (With AI).
import uiText from '../../../../contracts/ui_text.json';
import type { AgentMode, Door } from '../../backend/types';
import type { ModeHeadText } from '../../chat/ModeHead';
import { AI_HEAD } from '../../chat/strings';
import type { TabState } from '../../core/relate';
import type { RanBy } from '../../relate/engine';
import { RELATE_HEAD } from '../../relate/strings';
import type { ExploreMode } from './modes';

const TR = uiText.tab_runtime as { starting: string; page_answers: string; phase: Record<string, string>; restarting: Record<string, string>; error: Record<string, string> };

/** The door that ran the query. Anything not known as a Relate door is the page: the safe default never claims Relate. */
const doorOf = (r: RanBy | null | undefined): RanBy => (r === 'relate_local' || r === 'relate_tab' ? r : 'page');

/** The same rule as aiLive (modes.ts): a visitor's own key or a hosted agent. Replays do not count. */
const live = (a: AgentMode | null | undefined): boolean => a === 'byok' || a === 'hosted';

/** What the tab runtime means for the Without AI header. `none`: the tab plays no part here (the header is the ranBy row). */
export type TabHead = { kind: 'none' } | { kind: 'ready' } | { kind: 'starting' | 'failed'; status: string };
export const NO_TAB: TabHead = { kind: 'none' };

export interface TabHeadInput {
  /** RELATE_TAB_WIRED, on the site build (the local app's door runs Relate itself). */
  wired: boolean;
  /** Health's door; null or undefined while it is not known. */
  door: Door | null | undefined;
  /** Health has not answered yet (useHealthState settled is false). On the site build the door will be the page's, so the row is shown already
   *  and the header does not change when Health arrives. A Health that failed (settled, no door) gives no row. */
  pending: boolean;
  /** Explore's auto-start will start Relate here: shouldAutoStart allows it and the browser has a module Worker and WebAssembly. */
  allowed: boolean;
  state: TabState;
  /** A Run waited TAB_WAIT_MS for Relate and the page answered it (tabEngine onGiveUp). Sticky for the visit. */
  waited: boolean;
  /** When ready: the store is the page's snapshot (engine.ts sameStore). */
  sameStore: boolean;
}

/** The tab row. Pure; the order of the checks is the truth table (modeHead.test.ts "the tab runtime rows"). */
export function tabHead(i: TabHeadInput): TabHead {
  const door = i.door ?? (i.pending ? 'fixture' : null);
  if (!i.wired || (door !== 'fixture' && door !== 'site')) return NO_TAB;
  const failed = (lead: string | null): TabHead => ({ kind: 'failed', status: lead ? `${lead} ${TR.page_answers}` : TR.page_answers });
  const st = i.state;
  if (st.s === 'failed') return failed(TR.error[st.code] ?? null);
  if (i.waited) return failed(null);
  if (st.s === 'ready' && i.door == null) return { kind: 'starting', status: TR.starting }; // ready before Health answered: the store is not checked yet
  if (st.s === 'ready') return i.sameStore ? { kind: 'ready' } : failed(null);
  if (!i.allowed) return failed(null);
  if (st.s === 'restarting') return { kind: 'starting', status: TR.restarting[st.reason]! };
  if (st.s === 'loading') return { kind: 'starting', status: `${TR.starting} ${TR.phase[st.phase]}` };
  return { kind: 'starting', status: TR.starting };
}

/**
 * The ranBy the With AI header may read. Until R4 (AI-ON-RELATE) the agent's tools run on hosted.ts's own engine, which is the page on the
 * site's doors, so Relate in this tab never names Relate in the With AI header; relate_local (the local door's Relate) does.
 */
export const agentRanBy = (r: RanBy | null | undefined): RanBy | null | undefined => (r === 'relate_tab' ? 'page' : r);

/**
 * WOA-WORDING reconcile (Orbit, 20 Nov): Relate runs Trace's fixed queries now, so a claim that Trace runs its Cypher is true: the tab
 * row is ready (on the page's own store), or there is no tab row and the engine is the local door's Relate. Starting is not running (a Run
 * waits and may end on the page); failed, waited, no auto-start and a stale store are the page's. The Ask tab's typed-Cypher notice reads it.
 */
export const traceRuns = (tab: TabHead, ranBy: RanBy | null | undefined): boolean => tab.kind === 'ready' || (tab.kind === 'none' && ranBy === 'relate_local');

/** The header of a mode's panel on this door. Pure: the same inputs give equal words; a fresh object each call. */
export function modeHead(mode: ExploreMode, agent: AgentMode | null | undefined, ranBy: RanBy | null | undefined, tab: TabHead = NO_TAB): ModeHeadText {
  if (mode !== 'relate') {
    const words = !live(agent) ? AI_HEAD.replay : doorOf(ranBy) === 'page' ? AI_HEAD.page : AI_HEAD.relate;
    return { label: words.label, line: words.line };
  }
  const door: RanBy = tab.kind === 'starting' || tab.kind === 'ready' ? 'relate_tab' : tab.kind === 'failed' ? 'page' : doorOf(ranBy);
  const words = RELATE_HEAD[door];
  return tab.kind === 'starting' || tab.kind === 'failed' ? { label: words.label, line: words.line, status: tab.status } : { label: words.label, line: words.line };
}
