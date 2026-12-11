// The real ports of the engine: two canvases and the tags, made inside the stage element. Only this file and start.ts touch the DOM.
import type { Layer, TagView } from './engine';
import { bakeFade } from './fade';
import type { Sprite } from './paint';
import type { Variant } from './layout';
import { CHAIN_NAMES, CHAIN_ROLES, DRAG_HINT, OWNER } from './strings';

export interface Made<T> { value: T; el: HTMLElement }

function layer(host: HTMLElement, cls: string): Layer & { el: HTMLCanvasElement } {
  const el = document.createElement('canvas');
  el.className = `hh-canvas ${cls}`;
  host.appendChild(el);
  const ctx = el.getContext('2d');
  if (!ctx) throw new Error('no 2d canvas');
  return {
    el, ctx,
    resize(w, h, dpr) {
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (el.width !== pw) el.width = pw;
      if (el.height !== ph) el.height = ph;
    },
  };
}

export function createLayers(host: HTMLElement): { bg: Layer & { el: HTMLCanvasElement }; fg: Layer & { el: HTMLCanvasElement } } {
  // neither layer has a CSS mask: the background gets its fades from a baked bitmap (makeMask), the chain layer above it is not faded
  return { bg: layer(host, 'hh-bg'), fg: layer(host, 'hh-fg') };
}

/** A tag that moves by transform only, and writes only when a value changes. */
function view(el: HTMLElement): TagView {
  let x = NaN;
  let y = NaN;
  let o = -1;
  let dim = false;
  let text = '';
  let left = false;
  return {
    place(nx, ny) {
      const rx = Math.round(nx * 100) / 100;
      const ry = Math.round(ny * 100) / 100;
      if (rx === x && ry === y) return;
      x = rx; y = ry;
      el.style.transform = `translate(${rx}px, ${ry}px)`;
    },
    setOpacity(v) { if (v !== o) { o = v; el.style.opacity = String(v); } },
    setDim(d) { if (d !== dim) { dim = d; el.classList.toggle('is-dim', d); } },
    setText(s) { if (s !== text) { text = s; el.textContent = s; } },
    setSide(l) { if (l !== left) { left = l; el.classList.toggle('is-left', l); } },
  };
}

function el(host: HTMLElement, cls: string, html = ''): HTMLElement {
  const e = document.createElement('div');
  e.className = `hh-tag ${cls}`;
  e.innerHTML = html;
  host.appendChild(e);
  return e;
}

export function createTags(host: HTMLElement, variant: Variant): { chain: TagView[]; owner: TagView; hint: TagView; hover: TagView; els: HTMLElement[] } {
  const chain = CHAIN_NAMES.map((name, k) => el(host, `hh-chain hh-chain-${variant}-${k}`, `<b>${name}</b><span>${CHAIN_ROLES[k]}</span>`));
  const owner = el(host, 'hh-owner', `<span><b>${OWNER}</b></span><svg viewBox="0 0 8 5" width="8" height="5" aria-hidden="true"><path d="M1 1l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`);
  const hint = el(host, 'hh-hint', DRAG_HINT);
  const hover = el(host, 'hh-name');
  const els = [...chain, owner, hint, hover];
  for (const e of els) e.style.opacity = '0';
  return { chain: chain.map(view), owner: view(owner), hint: view(hint), hover: view(hover), els };
}

/** A dot of radius r in a colour, drawn once into a small canvas (one css px of room round it), at the device pixel ratio. */
export function makeSprite(r: number, color: string, dpr: number): Sprite {
  const el = document.createElement('canvas');
  const size = Math.ceil((2 * r + 2) * dpr);
  el.width = size;
  el.height = size;
  const ctx = el.getContext('2d');
  if (ctx) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, r * dpr, 0, Math.PI * 2);
    ctx.fill();
  }
  return { src: el, w: size / dpr, h: size / dpr };
}

/** The baked fades of the background (fade.ts) for a box w by h css px at the device pixel ratio: an alpha bitmap the engine multiplies each frame by. */
export function makeMask(w: number, h: number, dpr: number, left: boolean): CanvasImageSource {
  const el = document.createElement('canvas');
  const pw = Math.max(1, Math.round(w * dpr));
  const ph = Math.max(1, Math.round(h * dpr));
  el.width = pw;
  el.height = ph;
  const ctx = el.getContext('2d');
  if (ctx) {
    ctx.setTransform(pw / w, 0, 0, ph / h, 0, 0);
    bakeFade(ctx, w, h, left);
  }
  return el;
}
