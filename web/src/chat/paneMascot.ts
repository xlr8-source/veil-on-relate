// The pair in the Explore chat header (the V, then Archie): one size table, and the V's idle life.
// Sizes (PANE-MASCOT, owner #698/#771): the V's art fills 63 percent of its svg box. The body path is 87.5 of 160 units high and the rounded
// corners are a 14 unit stroke around it (2 x --vm-round, 7), so it is painted 101.5 units high; limbs and marks need the rest of the box.
// The V box is PANE_V, its painted body is PANE_V * 0.634 high, and Archie is drawn exactly that high, at his own ratio, with no letterbox.
// paneMascot.test.tsx reads the share from the art file and the token and pins it; e2e/pane-mascot.spec.mjs measures the painted pixels of both.
import { useEffect, useState } from 'preact/hooks';
import type { MascotState } from '../contracts/mascot';
import { ARCHIE_CHAT_RATIO } from '../brandAssets';

/** The V's svg box, square. The header band is 68 px with 12 px padding, so 44 px is the room it has. */
export const PANE_V = 44;
/** Archie's height: the height the V's body is painted at (PANE_V times 101.5/160, 27.9). */
export const PANE_ARCHIE_H = 28;
/** Archie's width: his height at his own ratio. */
export const PANE_ARCHIE_W = Math.round(PANE_ARCHIE_H * ARCHIE_CHAT_RATIO);

/**
 * The V's idle life while it waits for a question: it naps (the breath), wakes, waves, naps again. All three are the V's own poses and none says
 * work is happening (no thinking, no pointing), so an idle pane never looks busy. The machine stays asleep through it: this is a look, not a state.
 */
export const IDLE_LOOP: readonly { state: MascotState; ms: number }[] = [
  { state: 'asleep', ms: 3000 },
  { state: 'waking', ms: 600 },
  { state: 'done', ms: 1800 },
];

/** How long the V keeps still after the page has started: Relate's first plan and draw (the graph waits only PLAN_WAIT_MS for it) get the page to themselves. */
export const STARTUP_HOLD_MS = 4000;

/**
 * True while the page is starting and for STARTUP_HOLD_MS after. A V that moves makes a frame every 16 ms for ever; on a cold first visit
 * (and on a slow phone) those frames took the main thread from Relate's first draw, so the run line stayed on "Picked on this page"
 * (MASCOT-RED-REPRO-1128). The V holds a still frame until the start is over, then lives. A page that never starts gives no hold.
 */
export function useStartupHold(starting: boolean): boolean {
  const [held, setHeld] = useState(starting);
  useEffect(() => {
    if (starting) { setHeld(true); return; }
    const timer = setTimeout(() => setHeld(false), STARTUP_HOLD_MS);
    return () => clearTimeout(timer);
  }, [starting]);
  return held || starting;
}

/**
 * The pose to draw instead of the machine's, or null. It runs only while `idle` (the machine is asleep and the panel is open), the V is on
 * screen and the visitor did not ask for calm; each step is one timeout, so nothing runs per frame and nothing is left behind when it stops.
 */
export function useIdleLife(box: Element | null, idle: boolean, calm: boolean): MascotState | null {
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!idle || calm || !box || typeof IntersectionObserver !== 'function') { setVisible(false); return; }
    const io = new IntersectionObserver((entries) => { const last = entries[entries.length - 1]; if (last) setVisible(last.isIntersecting); });
    io.observe(box);
    return () => io.disconnect();
  }, [box, idle, calm]);
  const run = idle && visible && !calm;
  useEffect(() => {
    if (!run) { setStep(0); return; }
    const timer = setTimeout(() => setStep((n) => (n + 1) % IDLE_LOOP.length), IDLE_LOOP[step]!.ms);
    return () => clearTimeout(timer);
  }, [run, step]);
  return run ? IDLE_LOOP[step]!.state : null;
}
