// The hero's layout on force-graph (MIT, Vasco Asturiano; owner #703: a ready library with its default drag). force-graph runs on a
// transparent canvas over the hero's two layers and draws nothing: it owns the drag (pin the node to the pointer, reheat at alpha target
// 0.3; on release unpin and cool) and the engine that moves the nodes. The hero's engine reads the positions and paints them (engine.ts).
// The only file that imports force-graph; it comes in with start.ts, after the page has settled.
import ForceGraph from 'force-graph';
import type { Layout } from './engine';
import { heroForces, heroLayout, type HeroLink, type HeroNode } from './forces';
import type { Graph } from './graph';

export interface LiveHooks {
  /** The library moved the nodes: a frame is wanted. */
  moved(): void;
  /** Node `id` is being dragged (every drag move). */
  grabbed(id: number): void;
  released(): void;
}
export interface Live {
  layout: Layout;
  /** Reduced motion: the dragged node moves, nothing else does. */
  setReduced(on: boolean): void;
  setVisible(on: boolean): void;
  destroy(): void;
}

export function mountLive(host: HTMLElement, g: Graph, hooks: LiveHooks, reduced: boolean): Live {
  const el = document.createElement('div');
  el.className = 'hh-live';
  host.appendChild(el);
  const fg = new ForceGraph<HeroNode, HeroLink>(el);
  // the library's own decay, put back once a new picture stands at rest
  const decay = fg.d3AlphaDecay();
  let settling = false;
  const layout = heroLayout(g, (d) => {
    // start at rest where the picture is composed: one warm-up tick takes the library's alpha from 1 to 0 before anything moves
    settling = true;
    fg.width(host.clientWidth).height(host.clientHeight).d3AlphaDecay(1).warmupTicks(1).graphData(d);
    place();
  });
  /** Keep the library's view 1:1 on the stage (it zooms to the node count after each update), so the pointer and the picture agree. */
  function place(): void {
    const d = layout.data();
    if (!d) return;
    if (settling && (d.nodes[0] as { index?: number } | undefined)?.index !== undefined) { settling = false; fg.d3AlphaDecay(decay); }
    if (fg.zoom() !== 1) fg.zoom(1);
    const c = fg.centerAt();
    const want = { x: fg.width() / 2 - d.cx, y: fg.height() / 2 - d.cy };
    if (Math.abs(c.x - want.x) > 0.01 || Math.abs(c.y - want.y) > 0.01) fg.centerAt(want.x, want.y);
  }
  fg.nodeLabel(() => '')
    .linkVisibility(false)
    .nodeCanvasObjectMode(() => 'replace')
    .nodeCanvasObject(() => undefined)
    .nodePointerAreaPaint((n, color, ctx) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 2 * Math.PI); ctx.fill(); })
    .enableZoomInteraction(false)
    .enablePanInteraction(false)
    .cooldownTicks(reduced ? 0 : Infinity)
    .onNodeDrag((n) => hooks.grabbed(n.id))
    .onNodeDragEnd(() => hooks.released())
    .onEngineTick(() => { place(); hooks.moved(); })
    .onEngineStop(() => { place(); hooks.moved(); });
  heroForces((name) => fg.d3Force(name));
  // d3-drag sets touch-action none, which would keep a phone from scrolling the page over the hero; a touch that starts on a node is kept
  // by start.ts instead
  const canvas = el.querySelector('canvas');
  if (canvas) canvas.style.touchAction = 'pan-y';
  return {
    layout,
    setReduced: (on) => { fg.cooldownTicks(on ? 0 : Infinity); },
    setVisible: (on) => { if (on) fg.resumeAnimation(); else fg.pauseAnimation(); },
    destroy: () => { fg._destructor(); el.remove(); },
  };
}
