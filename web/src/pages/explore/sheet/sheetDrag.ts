// One sheet gesture, with no DOM: feed it points, it reports the visible height to show and, on release, the snap to settle on. The head's
// pointer events and the body's touch events (a pull down from the top of the thread) both drive one of these.
import { clampPosition, heightOf, isDrag, nextSnap, velocity, SLOP, type Heights, type Sample, type Snap } from './sheetMath';

export type DragStatus = 'idle' | 'drag' | 'rejected';

export interface DragOptions {
  /** The snap the gesture begins at. */
  from: Snap;
  heights(): Heights;
  /** 'down': only a pull downward may start a drag (the body: an upward move is the thread scrolling). */
  startDir?: 'any' | 'down';
  /** The visible height the sheet should show right now. */
  onMove(p: number): void;
  /** The release: the snap to settle on, and the height it was released at. */
  onEnd(snap: Snap, p: number): void;
}

export interface Drag {
  down(x: number, y: number, t: number): void;
  move(x: number, y: number, t: number): DragStatus;
  /** 'tap' when the gesture never became a drag (or was rejected), 'release' when it ended at a snap. */
  up(t: number): 'tap' | 'release';
  /** The system took the gesture away: settle on the nearest snap. */
  cancel(t: number): void;
  readonly dragging: boolean;
}

export function createDrag(o: DragOptions): Drag {
  let x0 = 0;
  let y0 = 0;
  let refY = 0;
  let dragging = false;
  let rejected = false;
  let p = 0;
  let samples: Sample[] = [];
  const settle = (vy: number) => {
    const snap = nextSnap(o.from, p, vy, o.heights());
    o.onEnd(snap, p);
  };
  return {
    get dragging() { return dragging; },
    down(x, y, t) {
      x0 = x; y0 = y; refY = y; dragging = false; rejected = false;
      p = heightOf(o.from, o.heights());
      samples = [{ t, y }];
    },
    move(x, y, t) {
      if (rejected) return 'rejected';
      samples.push({ t, y });
      if (!dragging) {
        const dx = x - x0;
        const dy = y - y0;
        if (o.startDir === 'down' && dy < -SLOP) { rejected = true; return 'rejected'; }
        if (!isDrag(dx, dy)) return 'idle';
        if (o.startDir === 'down' && dy < 0) return 'idle';
        dragging = true;
        refY = y; // the sheet starts moving from where the slop was crossed, so it never jumps
        p = heightOf(o.from, o.heights());
        o.onMove(p);
        return 'drag';
      }
      p = clampPosition(heightOf(o.from, o.heights()) + (refY - y), o.heights().full);
      o.onMove(p);
      return 'drag';
    },
    up(t) {
      if (!dragging) return 'tap';
      dragging = false;
      const last = samples[samples.length - 1];
      if (last && last.t < t) samples.push({ t, y: last.y });
      settle(velocity(samples));
      return 'release';
    },
    cancel() {
      if (!dragging) return;
      dragging = false;
      settle(0);
    },
  };
}
