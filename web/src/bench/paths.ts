// The scripted gestures, as pure functions of the time since the run began. Same gesture in every run and every browser.

export const RUN_MS = 3000;
export interface Size { w: number; h: number }
export interface Offset { dx: number; dy: number }

/** Pan: the pointer, held down on empty stage, sweeps a slow figure of eight (about 400 px per second on a laptop screen). */
export function panOffset(t: number, s: Size): Offset {
  return { dx: 0.22 * s.w * Math.sin((2 * Math.PI * t) / 1600), dy: 0.12 * s.h * Math.sin((2 * Math.PI * t) / 800) };
}

/** Drag: the pointer, held down on a node, goes round a circle through its start point, two turns in a run. */
export function dragOffset(t: number, s: Size): Offset {
  const R = Math.min(70, 0.12 * s.h);
  const a = (2 * Math.PI * 2 * t) / RUN_MS;
  return { dx: R * Math.sin(a), dy: R * (1 - Math.cos(a)) };
}

export interface WheelTick { t: number; dir: -1 | 1 }

/** Zoom: a wheel tick every `everyMs`, in (deltaY < 0) for the first half of the run and out for the second. */
export function wheelTicks(durationMs: number, everyMs: number): WheelTick[] {
  const out: WheelTick[] = [];
  for (let t = 0; t < durationMs; t += everyMs) out.push({ t, dir: t < durationMs / 2 ? -1 : 1 });
  return out;
}
