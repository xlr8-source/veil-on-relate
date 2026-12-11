// Drawing one frame. Two layers: the background (every node and edge but the chain, multiplied by the baked fades) and the chain (rings, four edges,
// the owner's capsule), which is not faded so the story stays at full strength where the field fades. Edges and nodes go into a few
// batched paths, so a frame costs a handful of strokes and fills, never one per edge. No shadow, filter or per-node gradient.
// The chain's links are rigid straight segments (HERO-CHAIN's look, kept by HERO-FINAL): no curve, no sag, no breathing rings.
import { CAPSULE } from './layout';
import { DASH } from './look';
import type { Graph } from './graph';
import type { Reveal } from './reveal';

export interface Palette {
  node: string; link: string; live: string; lilac: string; base: string; ink: string;
  /** The capsule is ink on a light page and the live lilac on a dark one. */
  dark: boolean;
  linkWidth: number;
}

export { HUB_R, LEAF_R } from './look';
import { HUB_R, LEAF_R } from './look';
export const RING_R = 5.5;
const TAU = Math.PI * 2;
/** A hovered node is drawn this much wider. */
const HOVER_GROW = 1.5;

/** A node's dot, drawn once into a small bitmap (css px size w by h): a frame stamps it, which costs far less than filling 700 circles. */
export interface Sprite { src: CanvasImageSource; w: number; h: number }
export interface Sprites { hub: Sprite; leaf: Sprite }

export interface Scene {
  g: Graph;
  w: number; h: number; dpr: number;
  /** Where each node is drawn now, in CSS px of the stage. */
  px: Float32Array; py: Float32Array;
  /** Drawn radius of each node (the owner has none: it is the capsule). */
  rad: Float32Array;
  palette: Palette;
  /** The dots of the hubs and the leaves in the palette's node colour; null until the first palette has been set. */
  sprites: Sprites | null;
  /** The baked fades of the box (fade.ts): an alpha bitmap each background frame is multiplied by; null until the first size is set. */
  mask: CanvasImageSource | null;
  /** The node the pointer is on or holding, or -1. */
  hovered: number;
  /** 1 for the hovered node and its neighbours (read only while the field is dimmed). */
  lit: Uint8Array;
  /** Strength of everything not lit: 1 at rest, the dimmed level while a node is hovered. */
  dim: number;
  reveal: Reveal;
  solid: Int32Array; dashed: Int32Array;
  cls: Uint8Array;
}

const FALLBACK: Palette = { node: '#57546a', link: '#cbc8d4', live: '#7a2fb0', lilac: '#b487d0', base: '#f4f3f7', ink: '#16141b', dark: false, linkWidth: 1.1 };

export function newScene(g: Graph, w: number, h: number, dpr = 1): Scene {
  const rad = new Float32Array(g.n);
  for (let i = 0; i < g.n; i++) rad[i] = g.kind[i] === 'hub' ? HUB_R : g.kind[i] === 'leaf' ? LEAF_R : 0;
  const solid: number[] = [];
  const dashed: number[] = [];
  g.edges.forEach((e, i) => { if (!e.chain) (e.dashed ? dashed : solid).push(i); });
  return {
    g, w, h, dpr,
    px: new Float32Array(g.n), py: new Float32Array(g.n), rad,
    palette: FALLBACK, sprites: null, mask: null, hovered: -1, lit: new Uint8Array(g.n), dim: 1,
    reveal: { node: [1, 1, 1, 1, 1], edge: [1, 1, 1, 1], hint: 0 },
    solid: Int32Array.from(solid), dashed: Int32Array.from(dashed),
    cls: new Uint8Array(g.edges.length),
  };
}

// edge classes while dimmed: 0 not lit, 1 lit, 2 touching the hovered node
function classify(s: Scene): void {
  const { g, lit, hovered, cls } = s;
  for (let i = 0; i < g.edges.length; i++) {
    const e = g.edges[i]!;
    cls[i] = !(lit[e.a] && lit[e.b]) ? 0 : e.a === hovered || e.b === hovered ? 2 : 1;
  }
}

function strokeEdges(ctx: CanvasRenderingContext2D, s: Scene, list: Int32Array, want: number, dashed: boolean): void {
  let any = false;
  ctx.beginPath();
  for (let k = 0; k < list.length; k++) {
    const i = list[k]!;
    if (want >= 0 && s.cls[i] !== want) continue;
    const e = s.g.edges[i]!;
    ctx.moveTo(s.px[e.a]!, s.py[e.a]!);
    ctx.lineTo(s.px[e.b]!, s.py[e.b]!);
    any = true;
  }
  if (!any) return;
  ctx.setLineDash(dashed ? [...DASH] : []);
  ctx.stroke();
}

function stampNodes(ctx: CanvasRenderingContext2D, s: Scene, litOnly: boolean | null): void {
  const sp = s.sprites;
  if (!sp) return;
  for (let i = 0; i < s.g.n; i++) {
    const r = s.rad[i]!;
    if (r === 0) continue;
    if (litOnly !== null && (s.lit[i] === 1) !== litOnly) continue;
    const dot = r === HUB_R ? sp.hub : sp.leaf;
    const k = i === s.hovered ? (r + HOVER_GROW) / r : 1;
    const w = dot.w * k;
    const h = dot.h * k;
    ctx.drawImage(dot.src, s.px[i]! - w / 2, s.py[i]! - h / 2, w, h);
  }
}

/** Multiply what is drawn so far by the baked fades: the soft edges, with no CSS mask for the browser to composite over the canvas. */
function fade(ctx: CanvasRenderingContext2D, s: Scene): void {
  if (!s.mask) return;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(s.mask, 0, 0, s.w, s.h);
  ctx.globalCompositeOperation = 'source-over';
}

export function paintBackground(ctx: CanvasRenderingContext2D, s: Scene): void {
  const p = s.palette;
  ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
  ctx.clearRect(0, 0, s.w, s.h);
  ctx.lineWidth = p.linkWidth;
  ctx.strokeStyle = p.link;
  if (s.dim >= 0.999) {
    ctx.globalAlpha = 1;
    strokeEdges(ctx, s, s.solid, -1, false);
    strokeEdges(ctx, s, s.dashed, -1, true);
    stampNodes(ctx, s, null);
    ctx.setLineDash([]);
    fade(ctx, s);
    return;
  }
  classify(s);
  ctx.globalAlpha = s.dim;
  strokeEdges(ctx, s, s.solid, 0, false);
  strokeEdges(ctx, s, s.dashed, 0, true);
  stampNodes(ctx, s, false);
  ctx.globalAlpha = 1;
  strokeEdges(ctx, s, s.solid, 1, false);
  strokeEdges(ctx, s, s.dashed, 1, true);
  stampNodes(ctx, s, true);
  ctx.lineWidth = p.linkWidth * 1.5;
  strokeEdges(ctx, s, s.solid, 2, false);
  strokeEdges(ctx, s, s.dashed, 2, true);
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  fade(ctx, s);
}

const strength = (s: Scene, i: number): number => (s.dim < 0.999 && !s.lit[i] ? s.dim : 1);

function stadium(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x - w / 2 + r, y - r);
  ctx.lineTo(x + w / 2 - r, y - r);
  ctx.arc(x + w / 2 - r, y, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x - w / 2 + r, y + r);
  ctx.arc(x - w / 2 + r, y, r, Math.PI / 2, (3 * Math.PI) / 2);
  ctx.closePath();
}

export function paintChain(ctx: CanvasRenderingContext2D, s: Scene): void {
  const p = s.palette;
  const c = s.g.chain;
  ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
  ctx.clearRect(0, 0, s.w, s.h);
  ctx.setLineDash([]);
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  const last = c.length - 1; // the owner
  // the links: each straight line drawn from its lower node as far as the one light has come (reveal.ts: it climbs from Company A to Person A)
  for (let k = 0; k < last; k++) {
    const f = s.reveal.edge[k]!;
    if (f <= 0) continue;
    const a = c[k]!;
    const b = c[k + 1]!;
    ctx.globalAlpha = Math.min(1, f * 4) * Math.min(strength(s, a), strength(s, b));
    if (k === 0) {
      const gr = ctx.createLinearGradient(s.px[a]!, s.py[a]!, s.px[b]!, s.py[b]!);
      gr.addColorStop(0, p.lilac);
      gr.addColorStop(1, p.live);
      ctx.strokeStyle = gr;
    } else ctx.strokeStyle = p.live;
    const x = s.px[a]!;
    const y = s.py[a]!;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (s.px[b]! - x) * f, y + (s.py[b]! - y) * f);
    ctx.stroke();
  }
  for (let k = 0; k < last; k++) {
    const t = s.reveal.node[k]!;
    if (t <= 0) continue;
    const i = c[k]!;
    const x = s.px[i]!;
    const y = s.py[i]!;
    ctx.globalAlpha = t * strength(s, i);
    ctx.fillStyle = p.base;
    ctx.beginPath();
    ctx.arc(x, y, RING_R, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = k === 0 ? p.lilac : p.live;
    ctx.stroke();
    if (k === 0) {
      ctx.fillStyle = p.lilac;
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, TAU);
      ctx.fill();
    }
  }
  const o = c[last]!;
  const t = s.reveal.node[last]!;
  if (t > 0) {
    const x = s.px[o]!;
    const y = s.py[o]!;
    ctx.globalAlpha = t * strength(s, o);
    stadium(ctx, x, y, CAPSULE.w, CAPSULE.h);
    ctx.fillStyle = p.dark ? p.live : p.ink;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = p.live;
    ctx.stroke();
    // the padlock: a body and a shackle, in the page colour
    ctx.fillStyle = p.base;
    ctx.fillRect(x - 3.5, y - 0.5, 7, 5);
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = p.base;
    ctx.beginPath();
    ctx.arc(x, y - 0.8, 2.2, Math.PI, 0);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
