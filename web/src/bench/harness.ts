// The browser side of the benchmark: record frame gaps and long tasks while a scripted gesture is sent to the graph as pointer
// and wheel events, the way a real mouse would send them. It reaches the graph only through GraphView (zoomBy, fit, screenPos).
import type { GraphView } from '../graph/types';
import { RUN_MS, dragOffset, panOffset, wheelTicks, type Size } from './paths';

export interface Recording { deltas: number[]; longTasks: number[]; /** Per frame: ms from the frame's start to the first task after it was drawn, i.e. the main thread's own work. */ work: number[] }
export type Step = (elapsedMs: number) => void;

const nextFrame = () => new Promise<number>((r) => requestAnimationFrame(r));
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export const longTaskSupported = () => typeof PerformanceObserver !== 'undefined' && (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask');

/** Record the gap between animation frames for `ms`, calling `step(elapsed)` once per frame, inside the frame, before the page paints. */
export async function record(ms: number, step?: Step): Promise<Recording> {
  const longTasks: number[] = [];
  let po: PerformanceObserver | null = null;
  if (longTaskSupported()) {
    po = new PerformanceObserver((l) => { for (const e of l.getEntries()) longTasks.push(e.duration); });
    po.observe({ entryTypes: ['longtask'] });
  }
  const deltas: number[] = [];
  const work: number[] = [];
  // a message posted inside a frame is handled after that frame's script, style, layout and paint: its delay from the frame start is the main thread's cost
  const ch = new MessageChannel();
  ch.port1.onmessage = (m: MessageEvent<number>) => { work.push(performance.now() - m.data); };
  let first = await nextFrame();
  let last = first;
  step?.(0);
  for (;;) {
    const t = await nextFrame();
    deltas.push(t - last);
    last = t;
    ch.port2.postMessage(t);
    const elapsed = t - first;
    if (elapsed >= ms) break;
    step?.(elapsed);
  }
  if (po) { for (const e of po.takeRecords()) longTasks.push(e.duration); po.disconnect(); }
  await sleep(20); // the last message
  ch.port1.close();
  return { deltas, longTasks, work };
}

/** The refresh rate: gaps between frames over `ms` of nothing happening. */
export async function idleGaps(ms: number): Promise<number[]> {
  return (await record(ms)).deltas;
}

// ---- pointer events -----------------------------------------------------------------------------------------------------

function aim(x: number, y: number): Element | null { return document.elementFromPoint(x, y); }

function pointer(type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number, down: boolean): void {
  const target = aim(x, y) ?? document.body;
  target.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true,
    button: type === 'pointermove' ? -1 : 0, buttons: down ? 1 : 0,
  }));
}

function wheel(x: number, y: number, dir: -1 | 1): void {
  const target = aim(x, y) ?? document.body;
  target.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, deltaY: dir * 120, deltaMode: 0 }));
}

// ---- the stage ------------------------------------------------------------------------------------------------------------

export interface Stage { el: HTMLElement; view: GraphView; ids: string[] }
interface Pt { x: number; y: number }

/** Where each node of the picture is, in page coordinates. Nodes not in the picture have no position and are left out. */
export function positions(st: Stage): Map<string, Pt> {
  const r = st.el.getBoundingClientRect();
  const out = new Map<string, Pt>();
  for (const id of st.ids) {
    const p = st.view.screenPos(id);
    if (p) out.set(id, { x: r.left + p.x, y: r.top + p.y });
  }
  return out;
}

export const stageSize = (st: Stage): Size => { const r = st.el.getBoundingClientRect(); return { w: r.width, h: r.height }; };

/** The point of the stage, inside the middle of it, farthest from every node: a place to press and pan without grabbing one. */
export function emptySpot(st: Stage): Pt {
  const r = st.el.getBoundingClientRect();
  const pts = [...positions(st).values()];
  let best: Pt = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  let bestD = -1;
  for (let i = 1; i < 10; i++) for (let j = 1; j < 8; j++) {
    const p = { x: r.left + (r.width * i) / 10, y: r.top + (r.height * j) / 8 };
    if (p.y > r.bottom - 90 && p.x < r.left + 260) continue; // the zoom and size controls sit bottom left
    let d = Infinity;
    for (const q of pts) d = Math.min(d, Math.hypot(q.x - p.x, q.y - p.y));
    if (d > bestD) { bestD = d; best = p; }
  }
  return best;
}

/** The best-connected node that sits inside the middle of the stage, to drag. */
export function dragTarget(st: Stage, degree: Map<string, number>): { id: string; at: Pt } | null {
  const r = st.el.getBoundingClientRect();
  let best: { id: string; at: Pt } | null = null;
  let bestDeg = -1;
  for (const [id, at] of positions(st)) {
    if (at.x < r.left + r.width * 0.25 || at.x > r.right - r.width * 0.25 || at.y < r.top + r.height * 0.25 || at.y > r.bottom - r.height * 0.25) continue;
    const d = degree.get(id) ?? 0;
    if (d > bestDeg) { bestDeg = d; best = { id, at }; }
  }
  return best;
}

/** How far the nodes moved on screen: the mean distance between two position snapshots of the nodes they share. */
export function meanShift(a: Map<string, Pt>, b: Map<string, Pt>): number {
  let s = 0;
  let n = 0;
  for (const [id, p] of a) { const q = b.get(id); if (q) { s += Math.hypot(p.x - q.x, p.y - q.y); n++; } }
  return n ? s / n : 0;
}

/** Wait until the picture holds still (no sampled node moves more than 0.3 px over 10 polls), or `maxMs`. */
export async function settle(st: Stage, maxMs = 20000): Promise<{ ms: number; timedOut: boolean }> {
  const t0 = performance.now();
  let prev = positions(st);
  let calm = 0;
  while (performance.now() - t0 < maxMs) {
    await sleep(100);
    const cur = positions(st);
    let max = 0;
    for (const [id, p] of cur) { const q = prev.get(id); if (q) max = Math.max(max, Math.hypot(p.x - q.x, p.y - q.y)); }
    calm = max < 0.3 && cur.size === prev.size ? calm + 1 : 0;
    prev = cur;
    if (calm >= 10) return { ms: performance.now() - t0, timedOut: false };
  }
  return { ms: performance.now() - t0, timedOut: true };
}

// ---- the three gestures ---------------------------------------------------------------------------------------------------

export interface Gesture { rec: Recording; moved: number }

export async function pan(st: Stage): Promise<Gesture> {
  const size = stageSize(st);
  const r = st.el.getBoundingClientRect();
  const from = emptySpot(st);
  const before = positions(st);
  pointer('pointermove', from.x, from.y, false);
  await nextFrame();
  pointer('pointerdown', from.x, from.y, true);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  let at = from;
  const rec = await record(RUN_MS, (t) => {
    const o = panOffset(t, size);
    at = { x: clamp(from.x + o.dx, r.left + 8, r.right - 8), y: clamp(from.y + o.dy, r.top + 8, r.bottom - 8) };
    pointer('pointermove', at.x, at.y, true);
  });
  pointer('pointerup', at.x, at.y, false);
  return { rec, moved: meanShift(before, positions(st)) };
}

export async function zoom(st: Stage): Promise<Gesture> {
  const r = st.el.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const ticks = wheelTicks(RUN_MS, 60);
  let i = 0;
  let mid = positions(st);
  const before = mid;
  let maxShift = 0;
  const rec = await record(RUN_MS, (t) => {
    while (i < ticks.length && ticks[i]!.t <= t) wheel(cx, cy, ticks[i++]!.dir);
    if (i === Math.floor(ticks.length / 2)) { mid = positions(st); maxShift = Math.max(maxShift, meanShift(before, mid)); }
  });
  return { rec, moved: Math.max(maxShift, meanShift(before, positions(st))) };
}

export async function drag(st: Stage, target: { id: string; at: Pt }): Promise<Gesture> {
  const size = stageSize(st);
  const { at } = target;
  pointer('pointermove', at.x, at.y, false);
  await nextFrame();
  await nextFrame();
  await nextFrame();
  pointer('pointerdown', at.x, at.y, true);
  let last = at;
  const during: { at: Pt | null } = { at: null };
  const rec = await record(RUN_MS, (t) => {
    const o = dragOffset(t, size);
    last = { x: at.x + o.dx, y: at.y + o.dy };
    pointer('pointermove', last.x, last.y, true);
    // one look at the node, an eighth of the way round (the circle is back at its start at the end of the run)
    if (during.at === null && t >= RUN_MS / 16) { const p = st.view.screenPos(target.id); if (p) { const r = st.el.getBoundingClientRect(); during.at = { x: r.left + p.x, y: r.top + p.y }; } }
  });
  pointer('pointerup', last.x, last.y, false);
  const seen = during.at;
  return { rec, moved: seen ? Math.hypot(seen.x - at.x, seen.y - at.y) : 0 };
}
