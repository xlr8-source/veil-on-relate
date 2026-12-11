// The block the owner pastes: plain text and the same data as JSON. Pure: it takes what was measured and writes it down.
import { JITTER_TOLERANCE_MS, intervalOf, type Pooled } from './stats';

export type Motion = 'pan' | 'zoom' | 'drag';

export interface Env {
  userAgent: string;
  devicePixelRatio: number;
  viewport: { w: number; h: number };
  renderer: string;
  refresh: { hz: number; rate: number };
  /** False when the browser has no long-task observer: the column then reads 0 and means nothing. */
  longTaskApi?: boolean;
}
export interface ViewInfo { name: string; nodes: number; edges: number }
export interface CellResult { view: string; motion: Motion; pooled: Pooled; /** The same gaps pooled at the 120 Hz interval, whatever the screen. */ v120: Pooled; /** And at the 144 Hz interval. */ v144: Pooled; /** Set when the numbers cannot be trusted, e.g. the gesture moved nothing. */ note?: string }
export interface Report { env: Env; views: ViewInfo[]; cells: CellResult[] }

export const RULE = `PASS when p95 frame gap <= 1000 / refresh (+${JITTER_TOLERANCE_MS} ms timestamp slack) and no frame gap is over 2x that interval, in every one of the 3 runs. drops@60 counts frames a 60 fps recording would lose (interval 16.67 ms); rec60 is yes only with zero. Every row is also judged against 8.33 ms (v120) and 6.94 ms (v144) from the same gaps, whatever the screen. A row marked INVALID moved nothing and has no verdict (n/a).`;

export const buildReport = (env: Env, views: ViewInfo[], cells: CellResult[]): Report => ({ env, views, cells });

const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : 'n/a');
const pad = (s: string, n: number) => s.padEnd(n);
const padL = (s: string, n: number) => s.padStart(n);

export function formatText(r: Report): string {
  const interval = intervalOf(r.env.refresh.rate);
  const head = [
    'Graph benchmark (fictional demo world, no network used)',
    `Browser: ${r.env.userAgent}`,
    `Device pixel ratio: ${r.env.devicePixelRatio}`,
    `Viewport: ${r.env.viewport.w} x ${r.env.viewport.h}`,
    `WebGL renderer: ${r.env.renderer}`,
    `Refresh: ${r.env.refresh.hz.toFixed(1)} Hz measured, nearest ${r.env.refresh.rate} Hz, interval ${interval.toFixed(2)} ms`,
    ...(r.env.longTaskApi === false ? ['Long tasks: not reported by this browser (that column is not measured)'] : []),
    ...r.views.map((v) => `${v.name}: ${v.nodes} nodes, ${v.edges} edges`),
    `Rule: ${RULE}`,
    '',
  ];
  const cols = ['view', 'motion', 'frames', 'p50', 'p95', 'max', 'dropped', '>2x', 'longtask', 'verdict', 'drops@60', 'rec60', 'main95', 'v120', 'drops120', '>2x@120', 'v144', 'drops144', '>2x@144'];
  const widths = [6, 7, 7, 7, 7, 7, 8, 4, 9, 8, 9, 5, 7, 5, 8, 7, 5, 8, 7];
  const left = new Set([0, 1, 9, 11, 13, 16]);
  const line = (cells: string[]) => cells.map((c, i) => (left.has(i) ? pad(c, widths[i]!) : padL(c, widths[i]!))).join(' ').trimEnd();
  const rows = r.cells.map((c) => {
    const s = c.pooled.stats;
    const v = (p: Pooled) => (c.note ? 'n/a' : p.verdict);
    return line([c.view, c.motion, String(s.frames), f2(s.p50), f2(s.p95), f2(s.max), String(s.dropped), String(s.over2x), String(s.longTasks), v(c.pooled), String(s.dropped60), s.dropped60 === 0 && s.frames > 0 ? 'yes' : 'no', f1(s.mainP95),
      v(c.v120), String(c.v120.stats.dropped), String(c.v120.stats.over2x), v(c.v144), String(c.v144.stats.dropped), String(c.v144.stats.over2x)]) + (c.note ? ` (INVALID: ${c.note})` : '');
  });
  return [...head, line(cols), ...rows, '(times in ms; p50, p95 and max over the gaps of all 3 runs; drops and counts summed; main95 = p95 of the page own work per frame: when it is far under the interval and p95 is not, the wait is the GPU or the display, not our script)'].join('\n');
}

const num = (x: number) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);

const cell = (s: Pooled['stats']) => ({ mainP95: num(s.mainP95), frames: s.frames, p50: num(s.p50), p95: num(s.p95), max: num(s.max), dropped: s.dropped, over2x: s.over2x, longTasks: s.longTasks, dropped60: s.dropped60 });
const target = (p: Pooled, invalid: boolean) => ({ verdict: invalid ? 'INVALID' : p.verdict, runVerdicts: p.runVerdicts, stats: cell(p.stats) });

export function toJson(r: Report) {
  return {
    tool: 'graph-bench',
    rule: RULE,
    env: { ...r.env, refresh: { hz: num(r.env.refresh.hz), rate: r.env.refresh.rate } },
    views: r.views,
    cells: r.cells.map((c) => ({
      view: c.view, motion: c.motion, ...(c.note ? { note: c.note } : {}), verdict: c.note ? 'INVALID' : c.pooled.verdict, runVerdicts: c.pooled.runVerdicts,
      stats: cell(c.pooled.stats), runs: c.pooled.runs.map(cell),
      v120: target(c.v120, !!c.note), v144: target(c.v144, !!c.note),
    })),
  };
}
