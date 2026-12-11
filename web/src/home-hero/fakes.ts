// Test doubles shared by the hero's engine tests: a canvas context that records every call, and the ports the engine draws through.
// Not imported by the page.
import type { Layout, Ports, TagView } from './engine';

export interface Recorder {
  calls: Record<string, number>;
  log: [string, unknown[]][];
  sets: Record<string, unknown>;
  ctx: CanvasRenderingContext2D;
  total(): number;
  reset(): void;
}

export function recorder(): Recorder {
  const calls: Record<string, number> = {};
  const log: [string, unknown[]][] = [];
  const sets: Record<string, unknown> = {};
  const fn = (name: string) => (...args: unknown[]): unknown => {
    calls[name] = (calls[name] ?? 0) + 1;
    log.push([name, args]);
    return name.startsWith('create') ? { addColorStop: () => undefined } : undefined;
  };
  const ctx = new Proxy({}, {
    get: (_t, key: string) => (key in sets ? sets[key] : fn(key)),
    set: (_t, key: string, value) => { sets[key] = value; calls[`set:${key}`] = (calls[`set:${key}`] ?? 0) + 1; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return {
    calls, log, sets, ctx,
    total: () => Object.values(calls).reduce((a, b) => a + b, 0),
    reset: () => { for (const k of Object.keys(calls)) delete calls[k]; log.length = 0; },
  };
}

export interface FakeTag extends TagView {
  x: number; y: number; opacity: number; dimmed: boolean; text: string; left: boolean; writes: number;
}
export const fakeTag = (): FakeTag => {
  const t: FakeTag = {
    x: 0, y: 0, opacity: 0, dimmed: false, text: '', left: false, writes: 0,
    place(x, y) { t.x = x; t.y = y; t.writes++; },
    setOpacity(o) { t.opacity = o; t.writes++; },
    setDim(d) { t.dimmed = d; t.writes++; },
    setText(s) { t.text = s; },
    setSide(left) { t.left = left; },
  };
  return t;
};

/** A layout that holds the nodes where they were seeded until a test moves them (the library's engine stands in its place). */
export interface FakeLayout extends Layout { px: Float32Array; py: Float32Array; reach: Float32Array; seeds: number; move(i: number, x: number, y: number): void }
export const fakeLayout = (): FakeLayout => {
  const l: FakeLayout = {
    px: new Float32Array(), py: new Float32Array(), reach: new Float32Array(), seeds: 0,
    seed(px, py, reach) { l.px = px.slice(); l.py = py.slice(); l.reach = reach; l.seeds++; },
    x: (i) => l.px[i]!,
    y: (i) => l.py[i]!,
    move(i, x, y) { l.px[i] = x; l.py[i] = y; },
  };
  return l;
};

export interface FakePorts extends Ports {
  lay: FakeLayout;
  bgRec: Recorder; fgRec: Recorder;
  tagList: FakeTag[]; hover: FakeTag; hint: FakeTag; owner: FakeTag; chain: FakeTag[];
  cursors: string[]; frames: number[]; sizes: [number, number, number][]; spriteCalls: [number, string, number][];
  maskCalls: [number, number, number, boolean][];
}
export function fakePorts(): FakePorts {
  const bgRec = recorder();
  const fgRec = recorder();
  const chain = [fakeTag(), fakeTag(), fakeTag(), fakeTag()];
  const owner = fakeTag();
  const hint = fakeTag();
  const hover = fakeTag();
  const cursors: string[] = [];
  const frames: number[] = [];
  const sizes: [number, number, number][] = [];
  const spriteCalls: [number, string, number][] = [];
  const maskCalls: [number, number, number, boolean][] = [];
  const lay = fakeLayout();
  return {
    layout: lay, lay,
    bg: { ctx: bgRec.ctx, resize: (w, h, d) => { sizes.push([w, h, d]); } },
    fg: { ctx: fgRec.ctx, resize: () => undefined },
    tags: { chain, owner, hint, hover },
    cursor: (c) => { cursors.push(c); },
    sprite: (r, color, dpr) => { spriteCalls.push([r, color, dpr]); return { src: { r, color } as unknown as CanvasImageSource, w: Math.ceil(2 * r + 2), h: Math.ceil(2 * r + 2) }; },
    mask: (w, h, dpr, left) => { maskCalls.push([w, h, dpr, left]); return { w, h, dpr, left } as unknown as CanvasImageSource; },
    wake: () => { frames.push(1); },
    bgRec, fgRec, chain, owner, hint, hover, tagList: [...chain, owner, hint, hover], cursors, frames, sizes, spriteCalls, maskCalls,
  };
}
