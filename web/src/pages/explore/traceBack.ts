// Back in the Trace pane (owner #951): a click on the graph moves the report to that node and redraws the whole picture, worst in Focus mode, and
// the reader loses track. Every change of the report's subject while the report is on screen keeps the view he had here, newest first, and
// Back puts it back. Explore.tsx records and replays; this file only keeps the steps.
import type { SizeStep } from '../../graph/sizes';
import type { CameraHold } from '../../graph/types';

/** What the reader saw: the report's subject, the graph's centre and size step, the framing (the zoom, and where the centre node sat), the pinned card and the section kept on the graph. */
export interface TraceView {
  subject: string | null;
  focus: string | null;
  step: SizeStep | null;
  framing: CameraHold | null;
  pin: string | null;
  section: string | null;
}

/** The steps Back can take, newest first; past `limit` the oldest goes. */
export function createBackSteps(limit = 50) {
  const steps: TraceView[] = [];
  return {
    push(view: TraceView) { steps.push(view); if (steps.length > limit) steps.shift(); },
    pop: (): TraceView | null => steps.pop() ?? null,
    size: () => steps.length,
    clear() { steps.length = 0; },
  };
}
