// The engine of the live hero. It owns the state of the picture (where each node is drawn, what is hovered or held, how dim the rest is,
// how far the load reveal has got) and draws it through the ports it is given: two canvas layers, the tags, the cursor and a wake call.
// It knows nothing of the DOM, so the tests drive it with fakes. The page's glue (dom.ts, start.ts) builds the real ports.
import { fieldFor } from './field';
import type { Graph } from './graph';
import { nearest } from './hit';
import { CAPSULE, CHAIN_TAG_AT, HINT_GAP, OWNER_GAP, TAG_H, tagWidth } from './layout';
import { HUB_R, LEAF_R, newScene, paintBackground, paintChain } from './paint';
import type { Palette, Scene, Sprite } from './paint';
import { makeRng } from './rng';
import { reveal } from './reveal';

export interface TagView {
  /** Put the tag's anchor at x, y (px of the stage). */
  place(x: number, y: number): void;
  setOpacity(o: number): void;
  setDim(dimmed: boolean): void;
  setText?(text: string): void;
  /** Which side of its anchor the tag sits: false (default) to the right of it, true to the left. */
  setSide?(left: boolean): void;
}
export interface Layer { ctx: CanvasRenderingContext2D; resize(w: number, h: number, dpr: number): void }
/** Where the nodes are: the library's engine (live.ts, force-graph) moves them and owns the drag; the engine here only reads them. */
export interface Layout {
  /** Start over with the nodes at rest on these stage positions (px). `reach` is how far from its centre (px) a node takes a press. */
  seed(px: Float32Array, py: Float32Array, reach: Float32Array): void;
  /** Node i's position on the stage (px), as the layout has it now. */
  x(i: number): number;
  y(i: number): number;
}
export interface Ports {
  layout: Layout;
  bg: Layer;
  fg: Layer;
  tags: { chain: TagView[]; owner: TagView; hint: TagView; hover: TagView };
  cursor(kind: string): void;
  /** A dot of radius r (css px) in a colour, drawn once into a small bitmap for the device pixel ratio. */
  sprite(r: number, color: string, dpr: number): Sprite;
  /** The baked fades for a box w by h css px at a device pixel ratio (the wide box has the left ramp and the right fade, the phone box fades top and bottom only). */
  mask(w: number, h: number, dpr: number, left: boolean): CanvasImageSource;
  /** Ask for a frame: something changed while no frame was scheduled. */
  wake(): void;
}
export interface EngineOptions {
  /** False under reduced motion: no drift, no reveal, no dim fade. */
  motion: boolean;
  /** Whether the "Drag a node" hint may show at all (not on a phone, not with reduced motion). */
  hint: boolean;
  /** Called once, at the first drag. */
  onDrag?: () => void;
}
export type PointerKind = 'mouse' | 'pen' | 'touch';

/** Strength of what is not lit while a node is hovered. */
export const DIM = 0.35;
// seconds: the dim takes about 150 ms to settle in and lifts in under 80 ms
const TAU_IN = 0.05;
const TAU_OUT = 0.022;
// px from a node's edge: a thumb gets a little more room than a mouse, but not so much that most of the graph catches a swipe meant to scroll
const REACH = { mouse: 5, pen: 6, touch: 8 } as const;
const MAX_DT = 0.05;
/** One frame never moves the drift and reveal clock by more than this (seconds): a stall of a second still counts in full, so the chain is lit on time. A hidden tab resets the clock anyway. */
const MAX_CLOCK = 1.5;
/** The ambient drift moves about 3 px a second, so it is redrawn at most this often; interaction, the reveal and a moving layout run at display rate. */
const AMBIENT_MS = 1000 / 30;
/** Seconds of full-rate drawing after the start: the chain lights and the hint fades in. */
const LIVELY_UNTIL = 2.6;
/** Seconds of reveal clock after which the chain is lit and the hint is in. */
const HINT_DONE = 10;
/** A layout node that moved more than this (px) since the last frame keeps the frames at display rate. */
const STILL = 0.05;
const HOVER_TAG_GAP = 8;
const OWNER_HIT = 12;
const CHAIN_HIT = 6.5;
/** The ambient drift of each node on each axis: an amplitude of `min` px plus up to `spread` more, on a period of 5 to 11 seconds. */
export const DRIFT = { min: 1, spread: 1.6 } as const;

export class Engine {
  readonly scene: Scene;
  private readonly hitR: Float32Array;
  private readonly driftA: Float32Array;
  private readonly driftW: Float32Array;
  private readonly driftP: Float32Array;
  private readonly lx: Float32Array;
  private readonly ly: Float32Array;
  private readonly lastOpacity = new Map<object, number>();
  private readonly lastDim = new Map<object, boolean>();
  private motion: boolean;
  private visible = true;
  private last = -1;
  private seconds = 0;
  private grab = -1;
  private hintOn: boolean;
  private dragSent = false;
  private dimTarget = 1;
  private lastDraw = -1e9;
  private dirty = true;
  private spriteKey = '';
  private maskKey = '';
  private paletteSet = false;

  constructor(private readonly g: Graph, private readonly ports: Ports, private readonly opts: EngineOptions) {
    this.scene = newScene(g, 1, 1);
    this.motion = opts.motion;
    this.hintOn = opts.hint && opts.motion;
    this.hitR = Float32Array.from(this.scene.rad, (r, i) => (g.chain.includes(i) ? (g.kind[i] === 'owner' ? OWNER_HIT : CHAIN_HIT) : r + 1));
    const R = makeRng(g.variant === 'wide' ? 77 : 78);
    this.driftA = new Float32Array(g.n * 2);
    this.driftW = new Float32Array(g.n * 2);
    this.driftP = new Float32Array(g.n * 2);
    for (let i = 0; i < g.n * 2; i++) {
      this.driftA[i] = DRIFT.min + R() * DRIFT.spread;
      this.driftW[i] = (Math.PI * 2) / (5 + R() * 6);
      this.driftP[i] = R() * Math.PI * 2;
    }
    // no sway (HERO-FINAL): the chain stands still and rigid; only the rest of the field drifts
    for (const c of g.chain) { this.driftA[2 * c] = 0; this.driftA[2 * c + 1] = 0; }
    this.lx = new Float32Array(g.n);
    this.ly = new Float32Array(g.n);
    this.scene.reveal = reveal(0, this.motion);
  }

  // ----- configuration -----
  setSize(w: number, h: number, dpr: number): void {
    const s = this.scene;
    s.w = w; s.h = h; s.dpr = dpr;
    const f = fieldFor(this.g.variant, w, h);
    const g = this.g;
    this.ports.layout.seed(Float32Array.from(g.x, (x) => x * f.scale + f.offX), Float32Array.from(g.y, (y) => y * f.scale + f.offY),
      this.hitR.map((r) => r + REACH.touch));
    this.ports.bg.resize(w, h, dpr);
    this.ports.fg.resize(w, h, dpr);
    this.makeMask();
    this.makeSprites();
    this.wake();
  }
  setPalette(p: Palette): void { this.scene.palette = p; this.paletteSet = true; this.makeSprites(); this.wake(); }
  /** Something changed that the next frame must show: ask for it and take it out of the ambient rate. */
  private wake(): void { this.dirty = true; this.ports.wake(); }
  /** The baked fades: made again only when the box or the device pixel ratio changes. */
  private makeMask(): void {
    const s = this.scene;
    const key = `${s.w}x${s.h}@${s.dpr}`;
    if (this.maskKey === key) return;
    this.maskKey = key;
    s.mask = this.ports.mask(s.w, s.h, s.dpr, this.g.variant === 'wide');
  }
  /** The hub and leaf dots, for the palette's node colour and the device pixel ratio: made again only when one of the two changes. */
  private makeSprites(): void {
    const s = this.scene;
    const key = `${s.palette.node}@${s.dpr}`;
    if (this.spriteKey === key || !this.paletteSet) return;
    this.spriteKey = key;
    s.sprites = { hub: this.ports.sprite(HUB_R, s.palette.node, s.dpr), leaf: this.ports.sprite(LEAF_R, s.palette.node, s.dpr) };
  }
  setMotion(on: boolean): void {
    // coming back from reduced motion keeps the chain lit: the reveal is not played again
    if (on && !this.motion) this.seconds = HINT_DONE;
    this.motion = on;
    this.hintOn = this.hintOn && on;
    if (!on) { this.scene.dim = this.dimTarget; this.scene.reveal = reveal(0, false); }
    this.wake();
  }
  setVisible(v: boolean): void {
    this.visible = v;
    this.last = -1;
    if (v) this.wake();
  }
  /** The first live frame is the start of the reveal. */
  start(now: number): void { this.last = now; this.seconds = 0; }

  // ----- the frame -----
  /** Advance to `now` (ms) and draw. Returns whether another frame is wanted. */
  frame(now: number): boolean {
    if (!this.visible) return false;
    const raw = this.last < 0 ? 0 : (now - this.last) / 1000;
    const dt = Math.min(raw, MAX_DT);
    this.last = now;
    // the clock of the drift and the reveal follows the wall clock, so a slow machine lights the chain on time; only the dim takes the capped step
    if (this.motion) this.seconds += Math.min(raw, MAX_CLOCK);
    const s = this.scene;
    const g = this.g;
    const L = this.ports.layout;
    let moving = false;
    for (let i = 0; i < g.n; i++) {
      const x = L.x(i);
      const y = L.y(i);
      if (Math.abs(x - this.lx[i]!) > STILL || Math.abs(y - this.ly[i]!) > STILL) moving = true;
      this.lx[i] = x; this.ly[i] = y;
    }
    const busy = this.dirty || moving || this.grab >= 0 || s.dim !== this.dimTarget || this.seconds < LIVELY_UNTIL;
    if (this.motion && !busy && now - this.lastDraw < AMBIENT_MS - 1) return true;
    this.lastDraw = now;
    this.dirty = false;
    for (let i = 0; i < g.n; i++) {
      let dx = 0;
      let dy = 0;
      if (this.motion) {
        dx = this.driftA[2 * i]! * Math.sin(this.driftW[2 * i]! * this.seconds + this.driftP[2 * i]!);
        dy = this.driftA[2 * i + 1]! * Math.cos(this.driftW[2 * i + 1]! * this.seconds + this.driftP[2 * i + 1]!);
      }
      s.px[i] = this.lx[i]! + dx;
      s.py[i] = this.ly[i]! + dy;
    }

    let dimming = false;
    if (s.dim !== this.dimTarget) {
      if (!this.motion) s.dim = this.dimTarget;
      else {
        const tau = this.dimTarget < s.dim ? TAU_IN : TAU_OUT;
        s.dim += (this.dimTarget - s.dim) * (1 - Math.exp(-dt / tau));
        if (Math.abs(s.dim - this.dimTarget) < 0.004) s.dim = this.dimTarget;
        dimming = s.dim !== this.dimTarget;
      }
    }
    s.reveal = reveal(this.seconds, this.motion);
    if (!this.hintOn) s.reveal.hint = 0;
    paintBackground(this.ports.bg.ctx, s);
    paintChain(this.ports.fg.ctx, s);
    this.placeTags();
    return this.motion || moving || this.grab >= 0 || dimming;
  }

  private setOpacity(tag: TagView, o: number): void {
    if (this.lastOpacity.get(tag) === o) return;
    this.lastOpacity.set(tag, o);
    tag.setOpacity(o);
  }
  private setDim(tag: TagView, dimmed: boolean): void {
    if (this.lastDim.get(tag) === dimmed) return;
    this.lastDim.set(tag, dimmed);
    tag.setDim(dimmed);
  }
  private dimmed(i: number): boolean { return this.scene.dim < 0.999 && this.scene.lit[i] !== 1; }

  private placeTags(): void {
    const s = this.scene;
    const g = this.g;
    const t = this.ports.tags;
    const offs = CHAIN_TAG_AT[g.variant];
    const last = g.chain.length - 1; // the owner
    for (let k = 0; k < last; k++) {
      const id = g.chain[k]!;
      const [ox, oy] = offs[k]!;
      t.chain[k]!.place(s.px[id]! + ox!, s.py[id]! + oy!);
      this.setOpacity(t.chain[k]!, s.reveal.node[k]!);
      this.setDim(t.chain[k]!, this.dimmed(id));
    }
    const owner = g.chain[last]!;
    t.owner.place(s.px[owner]! - CAPSULE.w / 2 - OWNER_GAP, s.py[owner]!);
    this.setOpacity(t.owner, s.reveal.node[last]!);
    this.setDim(t.owner, this.dimmed(owner));
    const a = g.chain[0]!;
    const [hx, hy] = offs[0]!;
    t.hint.place(s.px[a]! + hx!, s.py[a]! + hy! + TAG_H + HINT_GAP);
    this.setOpacity(t.hint, s.reveal.hint);
    this.setDim(t.hint, this.dimmed(a));
    const h = s.hovered;
    if (h >= 0 && !g.chain.includes(h)) {
      t.hover.setText?.(g.name[h]!);
      const room = s.px[h]! + s.rad[h]! + HOVER_TAG_GAP + tagWidth(g.name[h]!.length) + HOVER_TAG_GAP;
      const left = room > s.w;
      t.hover.setSide?.(left);
      t.hover.place(left ? s.px[h]! - s.rad[h]! - HOVER_TAG_GAP : s.px[h]! + s.rad[h]! + HOVER_TAG_GAP, s.py[h]!);
      this.setOpacity(t.hover, 1);
    } else this.setOpacity(t.hover, 0);
  }

  // ----- the pointer -----
  private setHovered(id: number): void {
    const s = this.scene;
    if (id === s.hovered) return;
    s.hovered = id;
    if (id >= 0) {
      s.lit.fill(0);
      s.lit[id] = 1;
      for (const nb of this.g.adj[id]!) s.lit[nb] = 1;
    }
    this.dimTarget = id >= 0 ? DIM : 1;
    this.ports.cursor(id >= 0 ? 'grab' : '');
    this.wake();
  }

  /** Whether a node is under the point (the page uses this at touch start, to keep a swipe that starts on empty graph a scroll). */
  hit(x: number, y: number, kind: PointerKind): boolean {
    return nearest({ x: this.scene.px, y: this.scene.py, n: this.g.n }, this.hitR, x, y, REACH[kind]) >= 0;
  }

  pointerMove(x: number, y: number, kind: PointerKind): void {
    if (this.grab >= 0 || kind === 'touch') return;
    this.setHovered(nearest({ x: this.scene.px, y: this.scene.py, n: this.g.n }, this.hitR, x, y, REACH[kind]));
  }

  /** The layout is dragging node `id` (called on every drag move): it stays lit with its neighbours, the hint goes for good. */
  grabbed(id: number): void {
    if (this.grab !== id) {
      this.grab = id;
      this.setHovered(id);
      this.ports.cursor('grabbing');
      this.hintOn = false;
      if (!this.dragSent) { this.dragSent = true; this.opts.onDrag?.(); }
    }
    this.wake();
  }

  /** The drag ended (or the browser took the gesture): the dim lifts; the layout lets the nodes glide and settle. */
  released(): void {
    if (this.grab < 0) return;
    this.grab = -1;
    this.setHovered(-1);
    this.wake();
  }

  pointerLeave(): void {
    if (this.grab < 0) this.setHovered(-1);
  }
}
