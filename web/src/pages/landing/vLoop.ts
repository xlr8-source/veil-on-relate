// RV6: the V on the Landing is awake. It loops through its poses (all but the worried one), one change every 3 s, while its panel is on screen, and holds one
// still pose under reduced motion. The loop is one setInterval of V_LOOP_MS and one small re-render per change: no animation frame, no scroll
// listener, nothing per frame. The poses themselves are the V's own CSS (assets/mascot/own-v1/v.svg); this file only says which one and when.
import { useEffect, useState } from 'preact/hooks';
import type { MascotState } from '../../contracts/mascot';

export interface Pose { id: string; state: MascotState; variant?: 'foot_tap' }

/** One change every 3 s (owner RV6). */
export const V_LOOP_MS = 3000;

/**
 * The poses of the V in the loop: its states and the foot tap of thinking, but not "error" (a worried face beside the call to action reads as a
 * fault, review F2). The first is awake, so the first paint is never asleep; asleep is followed by waking, so the loop ends awake.
 */
export const V_LOOP: readonly Pose[] = [
  { id: 'listening', state: 'listening' },
  { id: 'thinking', state: 'thinking' },
  { id: 'thinking-foot-tap', state: 'thinking', variant: 'foot_tap' },
  { id: 'highlighting', state: 'highlighting' },
  { id: 'done', state: 'done' },
  { id: 'asleep', state: 'asleep' },
  { id: 'waking', state: 'waking' },
];

/** The one pose held under reduced motion: arms up and smiling. */
export const V_STILL: Pose = V_LOOP[4]!;
export const poseById = (id: string): Pose => V_LOOP.find((p) => p.id === id) ?? V_LOOP[0]!;

export type LoopMode = 'running' | 'paused' | 'still';

/**
 * The pose to draw and the mode. `box` is the element whose visibility drives the loop; `calm` is reduced motion; `hold` is a pose that
 * wins while it is set (the V listens while the button is hovered). The timer exists only while the box is on screen and not calm.
 */
export function useVLoop(box: Element | null, calm: boolean, hold: Pose | null): { pose: Pose; mode: LoopMode } {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (calm || !box || typeof IntersectionObserver !== 'function') { setVisible(false); return; }
    const io = new IntersectionObserver((entries) => { const last = entries[entries.length - 1]; if (last) setVisible(last.isIntersecting); });
    io.observe(box);
    return () => io.disconnect();
  }, [box, calm]);
  const run = visible && !calm;
  useEffect(() => {
    if (!run) return;
    const timer = setInterval(() => setIndex((n) => (n + 1) % V_LOOP.length), V_LOOP_MS);
    return () => clearInterval(timer);
  }, [run]);
  const mode: LoopMode = calm ? 'still' : run ? 'running' : 'paused';
  return { pose: hold ?? (calm ? V_STILL : V_LOOP[index]!), mode };
}
