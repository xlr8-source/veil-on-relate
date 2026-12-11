// The graph's Relate-in-this-tab words that outlived the run line. The line itself (a caption over the graph that said what picked the ids on screen, with Relate's
// time) is gone (OWNER-963, owner #963: no text over the graph); what stays is small and pure: the phases of Relate in this tab as the graph sees them, the
// Start button's label, and the one way the pages say a time that rounds to nothing. The words live in contracts/ui_text.json (graph.run_line).
import uiText from '../../../contracts/ui_text.json';

const W = uiText.graph.run_line;

/**
 * What Relate in this tab is doing, as the graph needs it (pages/explore/useGraphSource.ts graphPhase works it out):
 * - off: this door has no tab runtime (the local app runs Relate itself), or the page has not said yet.
 * - starting: Relate is loading or restarting in this tab.
 * - ready: Relate is ready in this tab on the page's own store; the view has a source.
 * - failed: Relate failed here (or a stale store, or a Run that waited and fell to the page): the page draws.
 * - declined: Relate did not start by itself here (Save-Data or under 4 GB, Orbit Q13) and could: the graph offers a Start button.
 */
export type GraphPhase = 'off' | 'starting' | 'ready' | 'failed' | 'declined';
export const GRAPH_PHASES: readonly GraphPhase[] = ['off', 'starting', 'ready', 'failed', 'declined'];

/** The Start button's label. The button calls a starter that lives outside src/graph (pages/explore/useGraphSource.ts startRelateInTab). */
export const START_LABEL: string = W.start;

const fmt = (n: number) => n.toLocaleString('en-GB');
/** Orbit: a time that rounds to 0 reads "<1 ms", never "0 ms". Explore's and Insights' lines use it too. */
export const msText = (ms: number) => (Math.round(ms) === 0 ? W.under_1 : fmt(Math.round(ms)));
