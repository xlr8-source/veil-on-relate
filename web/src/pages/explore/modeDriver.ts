// A gated view of the one graph. Each mode's panel drives the graph through its own gate: the gate records the last sync its panel applied and
// passes calls on only while its mode is active. So the graph never shows the other mode's answer, and the page re-applies a mode's record when
// that mode is shown again (or an empty one when it has none).
import type { Sync } from '../../contracts/ui';
import { EMPTY_SYNC, type GraphDriver } from '../../genui';

export type ModeDriver = GraphDriver & { last(): Sync | null; reapply(): void };

export function createModeDriver(view: GraphDriver, active: () => boolean): ModeDriver {
  let last: Sync | null = null;
  return {
    apply(sync) {
      if (!sync.lightOnly) last = sync; // a hover's light-only sync picks no picture: what the page re-applies on return is the last full one (OWNER-983)
      if (active()) view.apply(sync);
    },
    zoomTo(id) {
      if (active()) view.zoomTo(id);
    },
    screenPos: (id) => view.screenPos(id),
    last: () => last,
    reapply() {
      if (active()) view.apply(last ?? EMPTY_SYNC);
    },
  };
}
