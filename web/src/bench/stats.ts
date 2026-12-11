// The maths of the benchmark page, pure and unit-tested. Inputs are gaps between two animation frames in ms.
// Verdict rule (Orbit Q6, owner 15 Nov): a cell passes when p95 <= 1000 / refresh and no frame is over twice that interval.

export const STANDARD_RATES = [60, 75, 90, 120, 144, 165, 240] as const;
export type Rate = (typeof STANDARD_RATES)[number];

/** The video is recorded at 60 fps: drops are also counted against this interval. */
export const RECORDING_INTERVAL_MS = 1000 / 60;

/**
 * Timestamps of animation frames are quantised by the compositor, so a perfect run on a 120 Hz screen can read p95 = 8.5 ms against
 * 8.33. The p95 line gets this much slack and nothing else does: the 2x line and the drop counts are exact. The raw p95 is always printed.
 */
export const JITTER_TOLERANCE_MS = 0.25;

const sorted = (xs: readonly number[]) => [...xs].sort((a, b) => a - b);

export function median(xs: readonly number[]): number {
  if (xs.length === 0) return NaN;
  const s = sorted(xs);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** The value at index floor(p * n) of the sorted list, clamped to the last: the rule of the earlier S3b tables, so the numbers compare. */
export function percentile(xs: readonly number[], p: number): number {
  if (xs.length === 0) return NaN;
  const s = sorted(xs);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
}

export function nearestRate(hz: number): Rate {
  let best: Rate = STANDARD_RATES[0];
  for (const r of STANDARD_RATES) if (Math.abs(r - hz) < Math.abs(best - hz)) best = r;
  return best;
}

export const intervalOf = (rate: number) => 1000 / rate;

/** The refresh rate from frame gaps measured while nothing moves: the median gap, as Hz and as the nearest standard rate. */
export function refreshFromIdle(gaps: readonly number[]): { hz: number; rate: Rate } {
  const hz = 1000 / median(gaps);
  return { hz, rate: nearestRate(hz) };
}

/** Frames missed: for every gap over 1.5 intervals, round(gap / interval) - 1. */
export function droppedFrames(gaps: readonly number[], interval: number): number {
  let n = 0;
  for (const g of gaps) if (g > 1.5 * interval) n += Math.round(g / interval) - 1;
  return n;
}

/** Gaps longer than `factor` intervals. */
export const framesOver = (gaps: readonly number[], interval: number, factor: number) => gaps.filter((g) => g > factor * interval).length;

export interface CellStats {
  frames: number;
  p50: number;
  p95: number;
  max: number;
  /** Drops against the display's interval. */
  dropped: number;
  /** Frames over 2x the display's interval. */
  over2x: number;
  /** Long tasks (over 50 ms) seen during the run. */
  longTasks: number;
  /** Drops against 16.67 ms: what a 60 fps recording would lose. */
  dropped60: number;
  /** p95 of the main thread's own work per frame (script, style, layout, paint record), NaN when not measured. It tells a slow page from a slow GPU; it never changes the verdict. */
  mainP95: number;
}

export function summarize(gaps: readonly number[], longTaskMs: readonly number[], interval: number, work: readonly number[] = []): CellStats {
  let max = NaN;
  for (const g of gaps) if (!(g <= max)) max = g;
  return {
    frames: gaps.length,
    p50: median(gaps),
    p95: percentile(gaps, 0.95),
    max,
    dropped: droppedFrames(gaps, interval),
    over2x: framesOver(gaps, interval, 2),
    longTasks: longTaskMs.filter((d) => d > 50).length,
    dropped60: droppedFrames(gaps, RECORDING_INTERVAL_MS),
    mainP95: percentile(work, 0.95),
  };
}

export type Verdict = 'PASS' | 'FAIL';

export function verdict(s: CellStats, interval: number): Verdict {
  if (s.frames === 0) return 'FAIL';
  return s.p95 <= interval + JITTER_TOLERANCE_MS && s.over2x === 0 ? 'PASS' : 'FAIL';
}

export interface RunInput { deltas: readonly number[]; longTasks: readonly number[]; work?: readonly number[] }
export interface Pooled { stats: CellStats; runs: CellStats[]; runVerdicts: Verdict[]; verdict: Verdict }

/** The runs of one cell together: gaps pooled for p50 and p95, counts summed, and a pass only when every run passes on its own. */
export function pool(runs: readonly RunInput[], interval: number): Pooled {
  const per = runs.map((r) => summarize(r.deltas, r.longTasks, interval, r.work ?? []));
  const stats = summarize(runs.flatMap((r) => [...r.deltas]), runs.flatMap((r) => [...r.longTasks]), interval, runs.flatMap((r) => [...(r.work ?? [])]));
  const runVerdicts = per.map((s) => verdict(s, interval));
  return { stats, runs: per, runVerdicts, verdict: runVerdicts.length > 0 && runVerdicts.every((v) => v === 'PASS') ? 'PASS' : 'FAIL' };
}

/** The targets every cell is also judged against, whatever the screen the page runs on: a 120 Hz and a 144 Hz display. */
export const TARGET_RATES = [120, 144] as const;

export interface PooledCell { pooled: Pooled; v120: Pooled; v144: Pooled }

/** One cell pooled at the measured interval and, from the same gaps, at the 120 Hz and 144 Hz intervals. */
export function poolCell(runs: readonly RunInput[], interval: number): PooledCell {
  return { pooled: pool(runs, interval), v120: pool(runs, intervalOf(120)), v144: pool(runs, intervalOf(144)) };
}
