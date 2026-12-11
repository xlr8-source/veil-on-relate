// The browser half of the live hero: builds the ports (the layout is force-graph's, live.ts), starts the engine, and wires the pointer, the
// size, the visibility, the theme and the motion preference to it. Loaded by dynamic import after the page has settled (HomeHero.tsx), so none of this is in the first paint.
import { createLayers, createTags, makeMask, makeSprite } from './dom';
import { Engine } from './engine';
import { fieldShift } from './field';
import type { PointerKind } from './engine';
import { buildGraph } from './graph';
import { PHONE_QUERY } from './layout';
import { mountLive } from './live';
import { readPalette } from './palette';

export interface MountOptions {
  host: HTMLElement;
  /** Called once the first frame has been drawn. */
  onLive(): void;
}

const MOTION_QUERY = '(prefers-reduced-motion: reduce)';
/** The hint is gone for good after the first drag, on this page load. */
let dragged = false;

const kindOf = (e: PointerEvent): PointerKind => (e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'mouse');

/** Mount the engine for the box that fits the viewport; swap it when the viewport crosses the phone width. Returns the teardown. */
export function mountHero(opts: MountOptions): () => void {
  const { host } = opts;
  const phone = window.matchMedia(PHONE_QUERY);
  let teardown = mountVariant(host, phone.matches ? 'tall' : 'wide', opts.onLive);
  const swap = (): void => { teardown(); teardown = mountVariant(host, phone.matches ? 'tall' : 'wide', () => undefined); };
  phone.addEventListener('change', swap);
  return () => { phone.removeEventListener('change', swap); teardown(); };
}

function mountVariant(host: HTMLElement, variant: 'wide' | 'tall', onLive: () => void): () => void {
  const reduced = window.matchMedia(MOTION_QUERY);
  const layers = createLayers(host);
  const tags = createTags(host, variant);
  let raf = 0;
  let stopped = false;
  let first = true;
  const schedule = (): void => { if (!raf && !stopped) raf = requestAnimationFrame(tick); };
  const graph = buildGraph(variant);
  // the library's drag and engine (live.ts); `engine` is set on the next line, before anything can call these
  const live = mountLive(host, graph, {
    moved: schedule,
    grabbed: (id) => engine.grabbed(id),
    released: () => engine.released(),
  }, reduced.matches);
  const engine: Engine = new Engine(graph, {
    layout: live.layout,
    bg: layers.bg, fg: layers.fg, tags,
    cursor: (c) => { host.style.cursor = c; },
    sprite: makeSprite,
    mask: makeMask,
    wake: schedule,
  }, { motion: !reduced.matches, hint: variant === 'wide' && !reduced.matches && !dragged, onDrag: () => { dragged = true; } });
  function tick(t: number): void {
    raf = 0;
    if (stopped) return;
    if (first) { engine.start(t); }
    if (engine.frame(t)) schedule();
    if (first) { first = false; onLive(); }
  }

  const palette = (): void => {
    const cs = getComputedStyle(host);
    const dark = (host.closest('[data-theme]')?.getAttribute('data-theme') ?? document.documentElement.dataset['theme']) === 'dark';
    engine.setPalette(readPalette((n) => cs.getPropertyValue(n), dark));
  };
  const measure = (): void => {
    engine.setSize(host.clientWidth, host.clientHeight, Math.min(window.devicePixelRatio || 1, 2));
    // the still under the stage moves with the picture, so the hand-over shows no step (field.ts: a narrow, tall field moves the picture left)
    host.parentElement?.style.setProperty('--hh-shift', `${fieldShift(variant, host.clientWidth, host.clientHeight)}px`);
  };
  palette();
  measure();

  // ----- observers -----
  const resize = new ResizeObserver(measure);
  resize.observe(host);
  let inView = true;
  const sync = (): void => { const on = inView && !document.hidden; engine.setVisible(on); live.setVisible(on); };
  const seen = new IntersectionObserver((es) => { inView = es.at(-1)?.isIntersecting ?? true; sync(); });
  seen.observe(host);
  document.addEventListener('visibilitychange', sync);
  const themeWatch = new MutationObserver(palette);
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const root = host.closest('[data-theme]');
  if (root && root !== document.documentElement) themeWatch.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  const onMotion = (): void => { engine.setMotion(!reduced.matches); live.setReduced(reduced.matches); };
  reduced.addEventListener('change', onMotion);

  // ----- pointer: the drag is force-graph's (live.ts); here only the hover, the press and the touch. Positions are the stage's own (offsetX/Y).
  const move = (e: PointerEvent): void => engine.pointerMove(e.offsetX, e.offsetY, kindOf(e));
  const leave = (): void => engine.pointerLeave();
  // a press on a node keeps the field's text from being selected and the ask field from losing the keyboard
  const press = (e: MouseEvent): void => { if (engine.scene.hovered >= 0) e.preventDefault(); };
  // a touch that starts on a node drags it instead of scrolling; one that starts on empty graph is left alone and scrolls the page. Both run
  // in the capture phase: the library's drag stops the event on its canvas.
  const touch = (e: TouchEvent): void => {
    const t = e.touches[0];
    if (!t) return;
    const r = host.getBoundingClientRect();
    if (engine.hit(t.clientX - r.left, t.clientY - r.top, 'touch')) e.preventDefault();
  };
  host.addEventListener('pointermove', move);
  host.addEventListener('pointerleave', leave);
  host.addEventListener('mousedown', press, true);
  host.addEventListener('touchstart', touch, { passive: false, capture: true });

  schedule();
  return () => {
    stopped = true;
    if (raf) cancelAnimationFrame(raf);
    resize.disconnect(); seen.disconnect(); themeWatch.disconnect();
    host.parentElement?.style.removeProperty('--hh-shift');
    document.removeEventListener('visibilitychange', sync);
    reduced.removeEventListener('change', onMotion);
    host.removeEventListener('pointermove', move);
    host.removeEventListener('pointerleave', leave);
    host.removeEventListener('mousedown', press, true);
    host.removeEventListener('touchstart', touch, true);
    live.destroy();
    host.style.cursor = '';
    layers.bg.el.remove(); layers.fg.el.remove();
    for (const e of tags.els) e.remove();
  };
}
