// The benchmark maths, tested with hand-made frame-gap arrays (ms between two animation frames).
import { describe, expect, it } from 'vitest';
import {
  JITTER_TOLERANCE_MS, RECORDING_INTERVAL_MS, STANDARD_RATES, droppedFrames, framesOver, intervalOf, median, nearestRate, percentile, poolCell,
  refreshFromIdle, summarize, verdict, pool,
} from './stats';

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('median and percentile', () => {
  it('median of odd and even lists, unsorted input left alone', () => {
    const xs = [30, 10, 20];
    expect(median(xs)).toBe(20);
    expect(xs).toEqual([30, 10, 20]);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(Number.isNaN(median([]))).toBe(true);
  });
  it('p95 takes the value at index floor(0.95 n), clamped to the last (the rule of the S3b tables)', () => {
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100
    expect(percentile(hundred, 0.95)).toBe(96);
    expect(percentile([5, 1, 3], 0.95)).toBe(5);
    expect(percentile([7], 0.95)).toBe(7);
    expect(Number.isNaN(percentile([], 0.95))).toBe(true);
  });
});

describe('refresh rate', () => {
  it('snaps a measured Hz to the nearest standard rate', () => {
    expect(STANDARD_RATES).toEqual([60, 75, 90, 120, 144, 165, 240]);
    expect(nearestRate(59.7)).toBe(60);
    expect(nearestRate(119.2)).toBe(120);
    expect(nearestRate(143)).toBe(144);
    expect(nearestRate(100)).toBe(90); // 100 is 10 from 90 and 20 from 120
    expect(nearestRate(108)).toBe(120);
    expect(nearestRate(400)).toBe(240);
    expect(nearestRate(10)).toBe(60);
  });
  it('reads the idle median gap as Hz and snaps it', () => {
    const idle = [8.3, 8.4, 8.3, 8.3, 25, 8.4, 8.3]; // one stall does not move the median
    const r = refreshFromIdle(idle);
    expect(r.rate).toBe(120);
    expect(r.hz).toBeCloseTo(1000 / 8.3, 6);
    expect(refreshFromIdle([16.7, 16.6, 16.7]).rate).toBe(60);
  });
  it('interval of a rate in ms', () => {
    near(intervalOf(120), 1000 / 120);
    near(RECORDING_INTERVAL_MS, 1000 / 60);
  });
});

describe('dropped frames', () => {
  const I = 1000 / 60;
  it('a gap above 1.5 intervals counts round(gap/interval) - 1 frames, smaller gaps count nothing', () => {
    expect(droppedFrames([16.7, 16.6, 16.7], I)).toBe(0);
    expect(droppedFrames([24.9], I)).toBe(0); // under 1.5 x 16.67 = 25
    expect(droppedFrames([25.1], I)).toBe(1); // over the 1.5x line: round(1.506) - 1
    expect(droppedFrames([33.4], I)).toBe(1); // round(2.004) - 1
    expect(droppedFrames([50], I)).toBe(2); // round(3.0) - 1
    expect(droppedFrames([16.7, 100, 16.7, 33.3], I)).toBe(5 + 1); // round(6.0)-1 = 5 and 1
  });
  it('works against any interval', () => {
    const i120 = 1000 / 120;
    expect(droppedFrames([8.3, 8.4], i120)).toBe(0);
    expect(droppedFrames([16.7], i120)).toBe(1);
    expect(droppedFrames([25], i120)).toBe(2);
  });
  it('frames over 2x the interval', () => {
    expect(framesOver([16.7, 33.3, 33.4, 40, 100], I, 2)).toBe(3); // 33.33 is the line: 33.3 is under, 33.4 over
  });
});

describe('summarize', () => {
  it('gives frames, p50, p95, max, drops, frames over 2x, long tasks, and drops against the 60 fps recording', () => {
    // a 120 Hz display (interval 8.33): 94 clean frames, 5 at 17 ms (one dropped each), one at 60 ms
    const deltas = [...Array.from({ length: 94 }, () => 8.3), ...Array.from({ length: 5 }, () => 17), 60];
    const s = summarize(deltas, [55, 70], intervalOf(120));
    expect(s.frames).toBe(100);
    expect(s.p50).toBe(8.3);
    expect(s.p95).toBe(17);
    expect(s.max).toBe(60);
    expect(s.dropped).toBe(5 + 6); // five 17 ms gaps: round(2.04) - 1 = 1 each; the 60 ms gap: round(7.2) - 1 = 6
    expect(s.over2x).toBe(6); // 17 and 60 are both over 2 x 8.33 = 16.67
    expect(s.longTasks).toBe(2);
    expect(s.dropped60).toBe(3); // against 16.67 ms only the 60 ms gap is over 25: round(3.6) - 1
  });
  it('counts the 60 fps recording drops against 16.67 ms', () => {
    const s = summarize([8.3, 8.3, 50, 8.3], [], intervalOf(120));
    expect(s.dropped60).toBe(2);
    expect(s.dropped).toBe(Math.round(50 / (1000 / 120)) - 1);
  });
  it('an empty run is all zeros and NaN timings, never a pass', () => {
    const s = summarize([], [], intervalOf(60));
    expect(s.frames).toBe(0);
    expect(Number.isNaN(s.p95)).toBe(true);
    expect(verdict(s, intervalOf(60))).toBe('FAIL');
  });
});

describe('main-thread work per frame', () => {
  it('summarize reports the p95 of the work times when given, NaN when not', () => {
    const work = Array.from({ length: 100 }, (_, i) => (i < 95 ? 2 : 9)); // 95 frames of 2 ms, 5 of 9 ms
    expect(summarize([8.3, 8.3], [], 8.33, work).mainP95).toBe(9);
    expect(summarize([8.3, 8.3], [], 8.33, Array.from({ length: 20 }, () => 2)).mainP95).toBe(2);
    expect(Number.isNaN(summarize([8.3], [], 8.33).mainP95)).toBe(true);
  });
  it('the work time never changes the verdict', () => {
    const I = 1000 / 120;
    const slowWork = summarize(Array.from({ length: 50 }, () => 8.3), [], I, Array.from({ length: 50 }, () => 30));
    expect(verdict(slowWork, I)).toBe('PASS');
  });
  it('pool joins the work times of all runs', () => {
    const I = 1000 / 60;
    const p = pool([{ deltas: [16.7], longTasks: [], work: [1] }, { deltas: [16.7], longTasks: [], work: [5] }], I);
    expect(p.stats.mainP95).toBe(5);
  });
});

describe('verdict (Q6)', () => {
  const I = 1000 / 120;
  it('PASS when p95 is within one interval and no frame is over two', () => {
    expect(verdict(summarize(Array.from({ length: 50 }, () => 8.3), [], I), I)).toBe('PASS');
  });
  it('FAIL when p95 is over the interval', () => {
    const d = [...Array.from({ length: 80 }, () => 8.3), ...Array.from({ length: 20 }, () => 16.7)];
    expect(verdict(summarize(d, [], I), I)).toBe('FAIL');
  });
  it('FAIL when one frame is over twice the interval, even if p95 is fine', () => {
    const d = [...Array.from({ length: 99 }, () => 8.3), 20];
    const s = summarize(d, [], I);
    expect(s.p95).toBe(8.3);
    expect(verdict(s, I)).toBe('FAIL');
  });
  it('allows the stated timestamp jitter on the p95 and no more', () => {
    expect(JITTER_TOLERANCE_MS).toBe(0.25);
    const ok = summarize(Array.from({ length: 50 }, () => I + 0.2), [], I);
    expect(verdict(ok, I)).toBe('PASS');
    const bad = summarize(Array.from({ length: 50 }, () => I + 0.3), [], I);
    expect(verdict(bad, I)).toBe('FAIL');
  });
});

describe('drops at the edges of the 1.5x guard', () => {
  const I = 1000 / 60;
  it('a gap of exactly 1.5 intervals is not a drop; just over it, and 2 intervals, count', () => {
    expect(droppedFrames([I * 1.5], I)).toBe(0);
    expect(droppedFrames([I * 1.5 + 0.01], I)).toBe(1);
    expect(droppedFrames([I * 2], I)).toBe(1);
  });
  it('a gap under half an interval never counts a negative drop', () => {
    expect(droppedFrames([I * 0.4], I)).toBe(0);
    expect(droppedFrames([I * 0.4, I * 0.1, I * 0.49], I)).toBe(0);
    expect(droppedFrames([I * 0.4, I * 3], I)).toBe(2);
  });
});

describe('pooling at all three targets', () => {
  it('poolCell gives the measured, 120 Hz and 144 Hz pools from the same gaps', () => {
    const runs = [{ deltas: Array.from({ length: 60 }, () => 16.7), longTasks: [] as number[] }];
    const c = poolCell(runs, intervalOf(60));
    expect(c.pooled.verdict).toBe('PASS');
    expect(c.v120.verdict).toBe('FAIL');
    expect(c.v144.verdict).toBe('FAIL');
    expect(c.v120.stats.over2x).toBe(60); // 16.7 > 2 x 8.33
    expect(c.v144.stats.over2x).toBe(60); // 16.7 > 2 x 6.94
    expect(c.v120.stats.dropped).toBe(60); // round(16.7 / 8.33) - 1 = 1 per frame
    expect(c.v144.stats.dropped).toBe(60 * (Math.round(16.7 / intervalOf(144)) - 1));
  });
  it('a clean 120 Hz run passes v120 and fails v144', () => {
    const c = poolCell([{ deltas: Array.from({ length: 60 }, () => 8.33), longTasks: [] }], intervalOf(120));
    expect(c.v120.verdict).toBe('PASS');
    expect(c.v144.verdict).toBe('FAIL');
  });
});

describe('pooling three runs', () => {
  it('pools the gaps, sums counts, keeps the worst max, and passes only when every run passes', () => {
    const I = 1000 / 60;
    const good = Array.from({ length: 60 }, () => 16.7);
    const bad = [...Array.from({ length: 59 }, () => 16.7), 90];
    const runs = [
      { deltas: good, longTasks: [] as number[] },
      { deltas: bad, longTasks: [80] },
      { deltas: good, longTasks: [] as number[] },
    ];
    const p = pool(runs, I);
    expect(p.stats.frames).toBe(180);
    expect(p.stats.max).toBe(90);
    expect(p.stats.longTasks).toBe(1);
    expect(p.stats.dropped).toBe(Math.round(90 / I) - 1);
    expect(p.runVerdicts).toEqual(['PASS', 'FAIL', 'PASS']);
    expect(p.verdict).toBe('FAIL');
    expect(pool([runs[0]!, runs[2]!], I).verdict).toBe('PASS');
  });
});
