// The text block and the JSON the owner pastes.
import { describe, expect, it } from 'vitest';
import { RULE, buildReport, formatText, toJson, type CellResult, type Env, type Motion } from './report';
import { JITTER_TOLERANCE_MS, poolCell, type RunInput } from './stats';

const env: Env = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/200', devicePixelRatio: 1.25, viewport: { w: 1440, h: 900 }, renderer: 'ANGLE (Test GPU)', refresh: { hz: 119.8, rate: 120 } };
const I = 1000 / 120;
const clean = Array.from({ length: 30 }, () => 8.3);
const slow = [...Array.from({ length: 29 }, () => 8.3), 70];

const cell = (view: string, motion: Motion, runs: RunInput[], interval = I, note?: string): CellResult => ({ view, motion, ...poolCell(runs, interval), ...(note ? { note } : {}) });

const report = buildReport(env, [{ name: 'Focus', nodes: 121, edges: 98 }, { name: '1k', nodes: 1000, edges: 640 }], [
  cell('Focus', 'pan', [{ deltas: clean, longTasks: [] }, { deltas: clean, longTasks: [] }, { deltas: clean, longTasks: [] }]),
  cell('1k', 'drag', [{ deltas: clean, longTasks: [] }, { deltas: slow, longTasks: [90] }, { deltas: clean, longTasks: [] }]),
]);

describe('text block', () => {
  const text = formatText(report);
  it('names the browser, pixel ratio, viewport, WebGL renderer and the measured refresh rate', () => {
    expect(text).toContain('Browser: Mozilla/5.0 (X11; Linux x86_64) Chrome/200');
    expect(text).toContain('Device pixel ratio: 1.25');
    expect(text).toContain('Viewport: 1440 x 900');
    expect(text).toContain('WebGL renderer: ANGLE (Test GPU)');
    expect(text).toContain('Refresh: 119.8 Hz measured, nearest 120 Hz, interval 8.33 ms');
  });
  it('states node and edge counts of each view', () => {
    expect(text).toContain('Focus: 121 nodes, 98 edges');
    expect(text).toContain('1k: 1000 nodes, 640 edges');
  });
  it('has one table row per cell with the verdicts and the 60 fps recording drops', () => {
    const rows = text.split('\n').filter((l) => /^(Focus|1k)\s+(pan|zoom|drag)\s/.test(l));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/Focus\s+pan\s+90\s+8\.30\s+8\.30\s+8\.30\s+0\s+0\s+0\s+PASS\s+0\s+yes/);
    expect(rows[1]).toMatch(/1k\s+drag\s+90\s+8\.30\s+8\.30\s+70\.00\s+\d+\s+1\s+1\s+FAIL\s+\d+\s+no/);
  });
  it('prints the main-thread work column, n/a when it was not measured', () => {
    const text = formatText(report);
    expect(text).toMatch(/main95/);
    expect(text.split('\n').find((l) => /^Focus\s+pan/.test(l))).toMatch(/n\/a/);
    const withWork = buildReport(env, [], [cell('Focus', 'pan', [{ deltas: clean, longTasks: [], work: Array.from({ length: 30 }, () => 3.2) }])]);
    expect(formatText(withWork).split('\n').find((l) => /^Focus\s+pan/.test(l))).toMatch(/3\.2/);
  });
  it('carries no personal detail of its own and no network address', () => {
    expect(text).not.toMatch(/https?:\/\//);
  });
});

describe('120 and 144 Hz columns', () => {
  const sixty = Array.from({ length: 30 }, () => 16.7);
  const r = buildReport({ ...env, refresh: { hz: 60, rate: 60 } }, [], [cell('Focus', 'pan', [{ deltas: sixty, longTasks: [] }], 1000 / 60)]);
  it('a clean 60 Hz run passes the measured verdict and FAILS v120 and v144, in the text', () => {
    const text = formatText(r);
    const head = text.split('\n').find((l) => /^view\s+motion/.test(l))!;
    for (const c of ['v120', 'drops120', '>2x@120', 'v144', 'drops144', '>2x@144']) expect(head).toContain(c);
    const row = text.split('\n').find((l) => /^Focus\s+pan/.test(l))!;
    expect(row).toMatch(/\bPASS\b/);
    expect(row.match(/FAIL/g)).toHaveLength(2);
    expect(row).toMatch(/FAIL\s+30\s+30\s+FAIL\s+30\s+30\s*$/); // v120, drops120, >2x@120, v144, drops144, >2x@144
  });
  it('are in the json with their own counts, whatever the measured refresh', () => {
    const j = toJson(r).cells[0]!;
    expect(j.verdict).toBe('PASS');
    expect(j.v120.verdict).toBe('FAIL');
    expect(j.v120.stats.over2x).toBe(30);
    expect(j.v120.stats.dropped).toBe(30);
    expect(j.v144.verdict).toBe('FAIL');
    expect(j.v144.stats.over2x).toBe(30);
    expect(j.v144.stats.dropped).toBe(30 * (Math.round(16.7 / (1000 / 144)) - 1));
    expect(j.v120.runVerdicts).toEqual(['FAIL']);
  });
});

describe('precision and the rule text', () => {
  it('prints p50, p95 and max to two decimals', () => {
    const rr = buildReport(env, [], [cell('Focus', 'pan', [{ deltas: Array.from({ length: 30 }, () => 8.4), longTasks: [] }])]);
    expect(formatText(rr).split('\n').find((l) => /^Focus\s+pan/.test(l))).toMatch(/Focus\s+pan\s+30\s+8\.40\s+8\.40\s+8\.40/);
  });
  it('builds the rule text from the tolerance constant', () => {
    expect(RULE).toContain(`+${JITTER_TOLERANCE_MS} ms`);
    expect(RULE).not.toContain('+0.5 ms');
  });
});

describe('notes', () => {
  it('a cell whose gesture had no visible effect says so on its row and in the json', () => {
    const r = buildReport(env, [], [cell('Focus', 'drag', [{ deltas: clean, longTasks: [] }], I, 'no visible effect')]);
    expect(formatText(r)).toMatch(/Focus\s+drag .*\(INVALID: no visible effect\)/);
    expect(toJson(r).cells[0]!.note).toBe('no visible effect');
  });
  it('a row that moved nothing prints n/a in every verdict column and INVALID in the json, never PASS', () => {
    const r = buildReport(env, [], [cell('Focus', 'drag', [{ deltas: clean, longTasks: [] }], I, 'moved nothing')]);
    const row = formatText(r).split('\n').find((l) => /^Focus\s+drag/.test(l))!;
    expect(row).not.toMatch(/PASS|FAIL/);
    expect(row.match(/n\/a/g)!.length).toBeGreaterThanOrEqual(3); // verdict, v120, v144
    const j = toJson(r).cells[0]!;
    expect([j.verdict, j.v120.verdict, j.v144.verdict]).toEqual(['INVALID', 'INVALID', 'INVALID']);
  });
  it('says when the browser cannot report long tasks', () => {
    expect(formatText(buildReport({ ...env, longTaskApi: false }, [], []))).toContain('Long tasks: not reported by this browser');
    expect(formatText(report)).not.toContain('Long tasks: not reported');
  });
});

describe('json', () => {
  it('is the same data, with the per-run cells and the rule', () => {
    const j = toJson(report);
    expect(j.env.refresh.rate).toBe(120);
    expect(j.views).toHaveLength(2);
    expect(j.cells).toHaveLength(2);
    expect(j.cells[1]!.runs).toHaveLength(3);
    expect(j.cells[1]!.runVerdicts).toEqual(['PASS', 'FAIL', 'PASS']);
    expect(j.cells[1]!.verdict).toBe('FAIL');
    expect(j.rule).toMatch(/p95/);
    expect(JSON.parse(JSON.stringify(j)).cells[0].stats.frames).toBe(90);
  });
  it('turns NaN into null so the pasted JSON stays valid', () => {
    const empty = buildReport(env, [], [cell('Focus', 'pan', [{ deltas: [], longTasks: [] }])]);
    const s = JSON.stringify(toJson(empty));
    expect(JSON.parse(s).cells[0].stats.p95).toBeNull();
  });
});
