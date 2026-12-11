// The WebGL renderer: sigma 4 draws, graphology holds the graph, physics.ts moves it. Loaded on demand (see view.ts).
//
// World units are pixels at camera ratio 1, with y flipped for sigma (graph y = -simulation y). Two ways to place nodes:
//  - live: up to LIVE_MAX nodes run force-graph's engine (physics.ts) one tick a frame until it rests, then the loop stops; a drag is
//    force-graph's drag;
//  - precomputed: above it, positions are the offline ForceAtlas2 layout (scaled), nothing runs per frame, and a drag moves only the node.
// The camera never feeds the simulation: zoom and pan only change the view.
import Graph from 'graphology';
import Sigma from 'sigma';
import { extremityArrow, layerDashed, layerPlain, pathCurved, pathLine, sdfCircle, type FragmentLayer } from 'sigma/rendering';
import type { EdgeChip, NodeChip } from '../contracts/ui';
import { CONTROLS_AIR, LABEL_AIR, LABEL_PAD_CAP, extentDx, extentRatio, fitOffset, fitPads, fitRatio, type ExtentNode, type Rect } from './camera';
import { PHONE_MQ } from './phone';
import { DRAW_FAILED_NOTICE } from './fallback';
import type { GraphMarks } from './graphState';
import { LABEL_FAMILY, LABEL_FONT_CANVAS, LABEL_FONT_SIGMA, LABEL_SIZE, LABEL_WEIGHT } from './labelFont';
import { indexGraph, type GraphIndex } from './logic';
import { boxesOverlap, labelBox, LABEL_HEIGHT, medianNearest, placeEvery, segmentHitsBox, shortForms, type Box, type Disc, type EveryItem, type LabelSide, type Segment } from './labels';
import { PHYSICS } from './physics';
import { Reveal, lightTimes } from './reveal';
import { readDocumentMotion, readDocumentTheme, type GraphMotion, type GraphTheme } from './theme';
import type { CameraHold, CameraState, GraphEvents, RenderModel, Renderer } from './types';
import { movePolicy, reconcileSim, seedPosition, settleQuietly, type SimGraph } from './viewSim';
import { NO_HOVER, edgeAttrs, hoverDimFor, nodeAttrs, type HoverDim, type HoverState } from './visuals';

/** Largest node count that runs the live simulation. Set from measured frame times (see the S3b-fix report). */
export const LIVE_MAX = 1200;
/** Only the measurement page sets this (it imports it itself); the product never does. */
let liveMaxOverride: number | null = null;
export function setLiveMaxForMeasurement(n: number | null): void { liveMaxOverride = n; }
const liveMax = (): number => liveMaxOverride ?? LIVE_MAX;

/**
 * Frames in a row that may throw before the frame loop is ended for good and the notice is shown. A throw is logged and the picture
 * is made whole; a bug that throws on every frame would otherwise ask for the next frame for ever (on a view of more than 2,500
 * nodes and links the repair itself asks for one).
 */
export const MAX_FRAME_ERRORS = 3;

/**
 * The fill layer (owner ruling A, ask #369; kinds.ts): a person is a solid disc (0), a company a ring with an empty centre (1), a holding a ring
 * with a solid centre dot (2). The empty centre and the gap round the dot take the `hole` colour (the stage's own), so a link's end never shows
 * inside a ring. Picking still sees one solid disc because it reads the shape, not the layer.
 */
const KIND_LAYER: FragmentLayer = {
  name: 'kind',
  uniforms: [],
  attributes: [
    { name: 'fillColor', size: 4, type: 0x1401 /* UNSIGNED_BYTE */, normalized: true, source: 'color' },
    { name: 'holeColor', size: 4, type: 0x1401 /* UNSIGNED_BYTE */, normalized: true, source: 'hole' },
    { name: 'ringMode', size: 1, type: 0x1406 /* FLOAT */, source: 'ring' },
  ],
  glsl: `
vec4 layer_kind(vec4 v_fillColor, vec4 v_holeColor, float v_ringMode) {
  if (v_ringMode < 0.5) return v_fillColor;
  float rr = length(context.uv) / max(context.shapeSize, 0.0001);
  float edge = max(context.aaWidth * 2.0, 0.06);
  float ink = smoothstep(0.62 - edge, 0.62 + edge, rr);
  if (v_ringMode > 1.5) ink = max(ink, 1.0 - smoothstep(0.30 - edge, 0.30 + edge, rr));
  return vec4(mix(v_holeColor.rgb, v_fillColor.rgb, ink), v_fillColor.a);
}
`,
};

const BATCH_NODES = 600;
const MAX_BATCHES = 20;
const TICK_MS = 1000 / 60;
/**
 * The most simulation time a frame spends beyond its first tick, ms. With sigma's write and render (about 5 ms at 1k) and the browser's
 * own work, a 16.7 ms frame has room for one 1k tick (about 4 ms in the browser here), not two (EXPLORE-1K-PHYS frame profile).
 */
export const TICK_BUDGET_MS = 6;
/**
 * Owner ruling A item 1 (ask #369): no node text at rest. Names come only once the camera is past a zoom threshold, and then every node in view is
 * named. The threshold of a picture is the closer of two camera ratios: NAMES_MIN_ZOOM times closer than its fit (so the fit never shows names,
 * and one press of zoom in, 1.6 times, reaches it on a sparse picture), and the ratio at which the median gap between a node and its nearest
 * neighbour is NAMES_SPACING px on the screen (so a dense picture is spread enough that its names fit, cut with an ellipsis at worst).
 */
export const NAMES_MIN_ZOOM = 1.25;
export const NAMES_SPACING = 56;
const SYNC_ATTR_LIMIT = 2500; // nodes plus edges rewritten in one go; above it the rewrite is sliced over frames
const ATTR_SLICE_MS = 8;
/** A pointer that stays within this many screen px of where sigma saw it first move after a press is clicking the node, not dragging it: a hand shakes 1 to 3 px of the press, so up to twice that between two of its events. */
const DRAG_SLOP_PX = 6;
const diff = (a: { x: number; y: number }, b: { x: number; y: number }): [number, number] => [a.x - b.x, a.y - b.y];
const STAGE_SMALL = 400; // a view of this many nodes plus edges or fewer is built in one go even under reduced motion
const STAGE_CHUNK = 200; // nodes or edges per clock check while a staged view is built
/** The largest disc radius the picture draws, px: the fit keeps the edge of the disc, not its centre, inside the padded box. */
const MAX_DISC = 12;
const PLAIN_NODE = { mark: 'normal', glow: null } as const;
const PLAIN_EDGE = { mark: 'normal', order: null } as const;
const NO_STROKE = 'rgba(0,0,0,0)';
const edgeColours = (type: EdgeChip['type'], colour: string) => ({
  color: colour,
  solidColor: type === 'CONTROLS' ? colour : NO_STROKE,
  dashColor: type === 'OFFICER_OF' ? colour : NO_STROKE,
});

/** A view being built off screen under reduced motion, shown in one swap when it is done. */
interface Stage { step(budgetMs: number): boolean; cancelled: boolean }

/**
 * `dragAlone` (D-83, the Insights company box only): a drag moves the dragged node and nothing else. The engine is not woken, so no other node
 * follows and the camera stays; Explore leaves it off and its drags pull the group by the springs (D-82).
 */
export interface RendererOptions { reducedMotion: boolean; dragAlone?: boolean; loopCaptions?: boolean }

export function createSigmaRenderer(el: HTMLElement, events: GraphEvents & RendererOptions): Renderer {
  const r = new SigmaRenderer(el, events);
  // measurement hooks exist only in a build made for them (VITE_GRAPH_BENCH); the site build strips this call and the module
  if (import.meta.env.VITE_GRAPH_BENCH) void import('./bench').then((m) => m.attachBench(r));
  // the drag-knob sliders, dev only: only with `tune` in the page address (tunePanel.ts)
  if (typeof location !== 'undefined' && /[?&]tune\b/.test(location.href)) void import('./tunePanel').then((m) => m.mountTune());
  return r;
}

class SigmaRenderer implements Renderer {
  private graph = new Graph({ type: 'directed', multi: true });
  private sigma: Sigma;
  private theme: GraphTheme;
  private motion: GraphMotion;
  private model: RenderModel | null = null;
  private index: GraphIndex | null = null;
  private marks: GraphMarks | null = null;
  private marksVersion = 0;
  private hover: HoverState = NO_HOVER;
  private sim: SimGraph | null = null;
  private raf = 0;
  /** Frames in a row that threw, and whether that reached MAX_FRAME_ERRORS: the loop is over until the next `show`. */
  private frameErrors = 0;
  private halted = false;
  private first = true;
  private resolveFirst: (() => void) | null = null;
  private queue: (() => string[])[] = [];
  private lastQueue = 0;
  private lit = new Map<string, number>(); // node or edge id -> time its light switches on
  /** The nodes an answer added: hidden while they settle off screen, then faded in (reveal.ts). */
  private reveal = new Reveal();
  /** The last mark ran its lights (animated, motion allowed): a node that appears late is lit then. */
  private animateMarks = false;
  private pulses = new Map<string, number>(); // node id -> time its pulse started
  private observers: (() => void)[] = [];
  private refitWhenSettled = false;
  /** The reader took the camera (pan, wheel, a zoom button or a hop to a node): a resize or a redraw of the same picture leaves it where it is. */
  private userCamera = false;
  /** A row pick owns the camera until another explicit pick or the reader moves it. */
  private stickyPick = false;
  /** BACK-951: the framing Back handed over, for the picture centred on `held.focus` (holdCamera). */
  private held: CameraHold | null = null;
  private cover = 0; // px of the stage's bottom a page-level sheet hides (setCover); read by currentPads
  private job: { ids: string[]; at: number } | null = null;
  private stage: Stage | null = null;
  private lastFrame = 0;
  /** True while a frame runs: a kick from inside it continues the loop, it does not start it from rest. */
  private inFrame = false;
  private acc = 0;
  /**
   * The labels the last placement pass drew (labels.ts placeEvery), each with the side of its node it is drawn on; every other label is hidden.
   * In every view the renderer places the labels itself: sigma's own label grid never picks one.
   */
  private placed = new Map<string, LabelSide>();
  /** The names the last pass cut (with an ellipsis) to fit: the text drawn instead of the full name. */
  private cut = new Map<string, string>();
  /** The camera ratio at or below which names are on (see NAMES_SPACING), worked out from the picture at rest; null until it is. */
  private namesAt: number | null = null;
  /** The picture was moving at the last frame: when it stops, the labels are placed again on where it rests. */
  private wasMoving = false;
  /** The camera ratio of the last fit (the default zoom of this picture): names are never on at it. */
  private fittedRatio: number | null = null;
  private fitParallelWhenSettled = false;
  private labelTimer: ReturnType<typeof setTimeout> | null = null;
  private textWidths = new Map<string, number>();
  private measure: CanvasRenderingContext2D | null = null;
  private loopCaptionContext: CanvasRenderingContext2D | null | undefined;
  /** Layout units to world px: set on a fresh start from the nodes then shown, kept while the view grows so growing never moves a node. */
  private lframe: { k: number; cx: number; cy: number } | null = null;

  constructor(private el: HTMLElement, private ev: GraphEvents & RendererOptions) {
    this.theme = readDocumentTheme(el.ownerDocument, el);
    this.motion = readDocumentMotion(el.ownerDocument);
    this.sigma = new Sigma(this.graph, el, {
      primitives: {
        nodes: { shapes: [sdfCircle()], layers: [KIND_LAYER], variables: { ring: { type: 'number', default: 0 }, hole: { type: 'color', default: 'transparent' } }, label: { margin: 4, font: { family: LABEL_FAMILY, size: LABEL_SIZE, weight: LABEL_WEIGHT } } },
        edges: {
          paths: [pathLine(), pathCurved()], extremities: [extremityArrow({ lengthRatio: 4, widthRatio: 3 })],
          layers: [
            layerPlain({ color: { attribute: 'solidColor' } }),
            layerDashed({ dashColor: { attribute: 'dashColor' }, dashSize: { value: 6, mode: 'pixels' }, gapSize: { value: 4, mode: 'pixels' }, solidExtremities: true }),
          ],
          defaultHead: 'arrow',
        },
      },
      styles: {
        nodes: {
          x: { attribute: 'x' }, y: { attribute: 'y' }, size: { attribute: 'size', defaultValue: 6 }, color: { attribute: 'color' },
          opacity: { attribute: 'opacity', defaultValue: 1 }, ring: { attribute: 'ring', defaultValue: 0 }, hole: { attribute: 'hole', defaultValue: 'transparent' }, label: { attribute: 'label' },
          labelVisibility: { attribute: 'labelVis' }, labelColor: { attribute: 'labelColor' }, zIndex: { attribute: 'z' },
          labelPosition: { attribute: 'labelPos', defaultValue: 'right' },
          // sigma's own default label font is the generic sans-serif whatever the primitives say: the UI sans is set here, per node
          labelFont: LABEL_FONT_SIGMA,
          visibility: { attribute: 'vis', defaultValue: 'visible' },
          backdropVisibility: { attribute: 'halo' }, backdropColor: 'transparent', backdropShadowColor: 'transparent',
          backdropShadowBlur: 0, backdropPadding: { attribute: 'haloPad' }, backdropArea: 'node',
          backdropBorderColor: { attribute: 'haloBorder' }, backdropBorderWidth: { attribute: 'haloBorderWidth' },
        },
        edges: {
          // Sigma groups both directions of a node pair, and uses the same path for the stroke, head and label.
          path: 'straight', parallelPath: 'curved', parallelSpread: 0.5, head: 'arrow', size: { attribute: 'size' }, color: { attribute: 'color' },
          visibility: { attribute: 'vis', defaultValue: 'visible' },
          label: { attribute: 'label' }, labelVisibility: { attribute: 'labelVis' },
          labelColor: { attribute: 'labelColor' }, zIndex: { attribute: 'z' }, depth: { attribute: 'depth' },
          // the label is knocked out of its own line: the stage colour is painted under the text (E6)
          labelBackgroundColor: { attribute: 'labelBg' }, labelBackgroundPadding: { attribute: 'labelPad' },
        },
      },
      settings: {
        autoRescale: false, enableNodeDrag: true, enableEdgeEvents: true, renderEdgeLabels: true, labelDensity: 0.7, labelRenderedSizeThreshold: 3,
        // GRAPH-WATER round 3 (owner #825 B, smaller nodes): a node is picked (hover, click, drag) within 4 px round its drawn disc, so the
        // smallest 1k node (2.5 px on a desktop) is grabbed within 6.5 px; sigma's default is 0, the disc alone
        nodePickingPadding: 4,
        hideEdgesOnMove: false, hideLabelsOnMove: false,
        // a container with no size (the page is being left) must not throw from sigma's own resize listener
        allowInvalidContainer: true,
        dragPositionToAttributes: (pos: { x: number; y: number }, node: string) => this.onDrag(node, pos),
      } as never,
    } as never);

    this.sigma.on('enterNode', ({ node }) => this.setHover(node));
    this.sigma.on('leaveNode', () => this.setHover(null));
    // a press that moved the pointer decides its own selection (onDragEnd): sigma sends no click after 3 pointer events
    this.sigma.on('clickNode', ({ node }) => { if (!this.press) this.select(node); });
    this.sigma.on('clickEdge', ({ edge }) => this.ev.onSelectEdge?.(edge));
    this.sigma.on('clickStage', () => this.select(null));
    this.sigma.on('nodeDragStart', ({ node }) => this.onDragStart(node));
    this.sigma.on('nodeDragEnd', ({ node }) => this.onDragEnd(node));
    // the user took the camera: a grown view that settles later must not pull it back to its own fit
    this.sigma.on('downNode', () => { this.press = null; this.takeCamera(); });
    // a wheel or a double click ends it wherever the pointer is: sigma sends the Node or Edge version when it is over one, and still zooms
    for (const e of ['wheelStage', 'wheelNode', 'wheelEdge', 'doubleClickStage', 'doubleClickNode', 'doubleClickEdge'] as const) this.sigma.on(e, () => this.takeCamera());
    const onTouchMove = () => this.takeCamera();
    if (typeof el.addEventListener === 'function') {
      el.addEventListener('touchmove', onTouchMove, { passive: true });
      this.observers.push(() => el.removeEventListener('touchmove', onTouchMove));
    }
    // a left press pans and a right press turns the camera, begun on the empty stage (downStage) or on a line (downEdge; downNode took it above):
    // the reader has the camera once it moves while the press is down (a plain click, to close a card, moves none). The press ends on any up.
    // Sigma also sends a middle or side-button press as a down and never its up: it moves no camera, so it is not counted (it would stick).
    let pressed = false;
    for (const e of ['downStage', 'downEdge'] as const) {
      this.sigma.on(e, (p: { event?: { original?: unknown } }) => {
        this.cancelCameraAnimation();
        const button = (p.event?.original as MouseEvent | undefined)?.button; // a touch has none
        if (button === undefined || button === 0 || button === 2) pressed = true;
      });
    }
    for (const e of ['upStage', 'upNode', 'upEdge'] as const) this.sigma.on(e, () => { pressed = false; });
    this.sigma.getCamera().on('updated', () => { if (pressed) this.takeCamera(); });
    this.sigma.on('afterRender', () => {
      if (this.resolveFirst) {
        this.resolveFirst();
        this.resolveFirst = null;
      }
    });
    // labels are placed on the screen once the camera has stopped (and after every new view or look): none at rest, every one in view past the zoom threshold
    this.sigma.getCamera().on('updated', () => this.scheduleDeclutter());
    this.sigma.on('resize', () => this.scheduleDeclutter());
    this.watchTheme();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => this.onResize());
      ro.observe(el);
      this.observers.push(() => ro.disconnect());
    }
    this.sigma.on('afterRender', () => this.fixEdgeLabelFont());
    if (ev.loopCaptions) this.sigma.on('afterRender', () => this.drawLoopCaptions());
  }

  /** Cancel a camera animation at the input event, before Sigma applies the wheel/pan step. */
  private cancelCameraAnimation(): void {
    const cam = this.sigma.getCamera() as unknown as { cancelAnimation?: () => void };
    cam.cancelAnimation?.();
  }

  private takeCamera(): void {
    this.cancelCameraAnimation();
    this.refitWhenSettled = false;
    this.userCamera = true;
    this.stickyPick = false;
    this.held = null;
  }

  /** The stage changed size. Not when it has none (the page is being left, the observer reports the collapse) or after destroy. */
  private onResize(): void {
    if (this.destroyed || this.el.offsetWidth === 0 || this.el.offsetHeight === 0) return;
    this.sigma.resize();
    if (this.resizing || this.finishingResize) {
      (this.sigma as unknown as { render?: () => void }).render?.();
      return;
    }
    // Sigma's resize() updates backing canvas dimensions (which clears the bitmap) and emits `resize`, but does not schedule a paint.
    // In render-on-demand mode the blank canvas therefore remains until pointer input causes some other refresh.
    this.sigma.scheduleRender();
    // the picture was fitted to the stage as it was; the page may have laid out since (a chat panel, a footer). Fitted again, quietly, so the
    // next redraw does not have to correct it in front of the reader. A camera the reader has moved stays.
    if (!this.userCamera && this.model && !this.stage) this.fitCamera(false);
  }

  /**
   * Sigma 4.0.6 builds the edge-label program on the first render with a hard-coded generic sans-serif at normal weight (the program has
   * a TODO for it; no style reaches it). Once it exists its default face is switched to the label face, before any edge label is cut.
   * Pinned to the exact sigma version in package.json; if a later version changes the shape this does nothing and labels stay legible.
   */
  private edgeFontDone = false;
  private fixEdgeLabelFont(): void {
    if (this.edgeFontDone || this.destroyed) return;
    const program = (this.sigma as unknown as { internals?: { edgeLabelProgram?: { registerFont?(f: string, w: string, s: string): string; defaultFontKey?: string; labelGlyphCache?: Map<unknown, unknown> } } }).internals?.edgeLabelProgram;
    if (!program || typeof program.registerFont !== 'function') return;
    this.edgeFontDone = true;
    program.defaultFontKey = program.registerFont(LABEL_FAMILY, LABEL_WEIGHT, 'normal');
    program.labelGlyphCache?.clear(); // labels cut in the first face are cut again in this one
    this.sigma.scheduleRender();
  }

  // ---- data ----------------------------------------------------------------------------------------------------------

  show(model: RenderModel): Promise<void> | void {
    if (this.destroyed) return;
    // a new view (a smaller size, say) gives the loop a fresh start and takes the notice away
    this.frameErrors = 0;
    if (this.halted) { this.halted = false; this.ev.onNotice?.(null); }
    // the same nodes as are on screen (a new focus that names nodes already shown, say): the camera is left alone, nothing needs fitting
    const unchanged = !this.first && this.graph.order === model.nodes.length && model.nodes.every((n) => this.graph.hasNode(n.id));
    if (this.held && this.model?.focus === this.held.focus && model.focus !== this.held.focus) this.held = null; // the held picture is left
    this.model = model;
    if (unchanged) this.keepHeld(); // the same nodes get no fit, so the held camera is set here
    this.index = indexGraph(model);
    this.fitParallelWhenSettled = false;
    this.queue = [];
    this.job = null;
    this.stage = null;
    this.resetNames();
    const { live, hideEdgesOnMove, hideLabelsOnMove } = movePolicy(model.nodes.length, liveMax());

    // a big view hides edges and labels while the camera moves (sigma's own setting for big graphs): pan and zoom stay light
    this.sigma.setSetting('hideEdgesOnMove', hideEdgesOnMove);
    this.sigma.setSetting('hideLabelsOnMove', hideLabelsOnMove);
    // sigma's own label grid (it picks only 'auto' labels, and the renderer never leaves one to it: placeNames draws every label itself)
    this.sigma.setSetting('labelDensity', model.nodes.length <= 300 ? 0.8 : model.nodes.length <= 2000 ? 0.3 : 0.12);
    this.sigma.setSetting('labelGridCellSize', model.nodes.length <= 300 ? 100 : 150);

    if (!model.animate) return this.showStaged(model, live, unchanged);

    const want = new Set(model.nodes.map((n) => n.id));
    const had = new Set(this.graph.nodes());
    for (const id of had) if (!want.has(id)) { this.graph.dropNode(id); this.reveal.forget(id); }
    if (had.size === 0 || !model.nodes.some((n) => had.has(n.id))) this.lframe = null; // nothing carries over: start a fresh frame
    const fresh = model.nodes.filter((n) => !had.has(n.id));

    // simulation: bring the running one in line with the view (drop what is gone, add what is new), or start a fresh one
    this.sim = live ? reconcileSim(this.sim, this.simEnv(model)) : null;
    // an answer's added nodes are hidden while they settle off screen (nothing is drawn at a seed spot); any other redraw shows them
    if (this.sim?.quiet !== true) this.reveal.show(performance.now(), false);

    // new nodes are added in slices of about BATCH_NODES, one slice per frame tick, so a big step never freezes the page; the
    // first slice goes in at once.
    const batches = !this.first ? Math.min(MAX_BATCHES, Math.max(1, Math.ceil(fresh.length / BATCH_NODES))) : 1;
    const size = Math.ceil(fresh.length / batches) || 1;
    const batchOf = new Map<string, number>();
    fresh.forEach((n, i) => batchOf.set(n.id, Math.floor(i / size)));
    const edgeBuckets: EdgeChip[][] = Array.from({ length: batches }, () => []);
    for (const e of model.edges) {
      if (this.graph.hasEdge(e.id)) continue;
      const b = Math.max(batchOf.get(e.src) ?? 0, batchOf.get(e.dst) ?? 0);
      edgeBuckets[Math.min(b, batches - 1)]!.push(e);
    }
    const addSlice = (i: number): string[] => {
      const added: string[] = [];
      // decided when the slice goes in, not when the answer was shown: a grab in between ends the quiet settle and shows the set, and a
      // slice added after that must not be hidden behind a reveal that already happened
      const hide = this.sim?.quiet === true;
      for (const n of fresh.slice(i * size, (i + 1) * size)) { this.addNode(n, model, hide); added.push(n.id); }
      for (const e of edgeBuckets[i]!) {
        if (!this.graph.hasEdge(e.id) && this.graph.hasNode(e.src) && this.graph.hasNode(e.dst)) { this.addEdge(e); added.push(e.id); }
      }
      return added;
    };
    for (let i = 0; i < batches; i++) {
      if (i === 0) addSlice(0);
      else this.queue.push(() => addSlice(i));
    }
    if (fresh.length === 0) for (const e of model.edges) if (!this.graph.hasEdge(e.id)) this.addEdge(e);

    const firstDraw = this.first;
    this.first = false;
    if (!unchanged) {
      this.fitCamera(!firstDraw);
      this.refitWhenSettled = live;
      this.userCamera = false;
    }
    this.applyAttrs();
    this.kick();
    this.scheduleDeclutter();
    if (this.afterSwap) { this.resolveFirst = this.afterSwap; this.afterSwap = null; this.sigma.scheduleRender(); } // a staged first draw was replaced
    return firstDraw ? new Promise<void>((r) => { this.resolveFirst = r; this.sigma.scheduleRender(); }) : undefined;
  }

  /**
   * Reduced motion: no animation, and no long task either. The new picture is built off screen (positions settled by a sliced
   * run of the simulation, nodes, edges and looks added in chunks) while the old picture stays; then one swap shows the final state.
   */
  private showStaged(model: RenderModel, live: boolean, unchanged = false): Promise<void> | void {
    const stage: Stage = { cancelled: false, step: () => true };
    this.stage = stage;
    this.reveal.clear(); // reduced motion: the picture is built off screen and shown whole, at the final spot, with no fade
    const had = new Set(this.graph.nodes());
    if (had.size === 0 || !model.nodes.some((n) => had.has(n.id))) this.lframe = null;
    // the old simulation is taken over by the staged one; while it settles off screen nothing ticks it on screen
    const base = this.sim;
    this.sim = null;
    const staged: SimGraph | null = live ? reconcileSim(base, { ...this.simEnv(model), warm: false }) : null; // settled in slices below: no warm start in one go
    const next = new Graph({ type: 'directed', multi: true });
    const nodeIds = model.nodes.map((n) => n.id);
    let nodeAt = 0;
    let edgeAt = 0;
    let attrAt = 0;
    let marksAt = this.marksVersion;
    let phase: 'sim' | 'nodes' | 'edges' | 'attrs' | 'swap' = staged ? 'sim' : 'nodes';
    const firstDraw = this.first;
    this.first = false;
    const done = firstDraw ? new Promise<void>((r) => { this.resolveFirst = null; this.afterSwap = r; }) : undefined;
    stage.step = (budgetMs) => {
      if (stage.cancelled) return true;
      const t0 = performance.now();
      const over = () => performance.now() - t0 >= budgetMs;
      if (phase === 'sim') {
        if (!staged!.sim.runFor(Math.min(budgetMs, ATTR_SLICE_MS * 2))) return false;
        phase = 'nodes';
      }
      if (phase === 'nodes') {
        while (nodeAt < model.nodes.length) {
          const end = Math.min(model.nodes.length, nodeAt + STAGE_CHUNK);
          for (; nodeAt < end; nodeAt++) {
            const n = model.nodes[nodeAt]!;
            const sn = staged?.sim.get(n.id);
            const [x, y] = sn ? [sn.x, sn.y] : (this.shownAt(n.id) ?? this.positionFor(n, model)); // a node already on screen keeps its place
            next.addNode(n.id, { x, y: -y, size: 6, color: this.theme.node, label: n.text });
          }
          if (over()) return false;
        }
        phase = 'edges';
      }
      if (phase === 'edges') {
        while (edgeAt < model.edges.length) {
          const end = Math.min(model.edges.length, edgeAt + STAGE_CHUNK);
          for (; edgeAt < end; edgeAt++) {
            const e = model.edges[edgeAt]!;
            if (next.hasNode(e.src) && next.hasNode(e.dst) && !next.hasEdge(e.id)) next.addDirectedEdgeWithKey(e.id, e.src, e.dst, {
              size: this.theme.linkWidth, ...edgeColours(e.type, this.theme.link),
            });
          }
          if (over()) return false;
        }
        phase = 'attrs';
        marksAt = this.marksVersion;
      }
      if (phase === 'attrs') {
        const total = nodeIds.length + model.edges.length;
        while (attrAt < total) {
          const end = Math.min(total, attrAt + STAGE_CHUNK);
          for (; attrAt < end; attrAt++) {
            if (attrAt < nodeIds.length) this.applyNode(nodeIds[attrAt]!, performance.now(), next);
            else this.applyEdge(model.edges[attrAt - nodeIds.length]!.id, next);
          }
          if (over()) return false;
        }
        phase = 'swap';
      }
      // the swap: the finished graph replaces the old one in one step
      this.graph = next;
      this.sim = staged;
      this.sigma.setGraph(next);
      // sigma 4.0.6 keeps the graph it was built with inside its drag manager and setGraph does not update it, so a node of the new
      // graph could not be dragged ("could not find the node"). The pin in package.json is exact; the browser check drags after a swap.
      const dragManager = (this.sigma as unknown as { internals?: { dragManager?: { graph?: Graph } } }).internals?.dragManager;
      if (dragManager) dragManager.graph = next;
      if (!unchanged) { this.fitCamera(false); this.userCamera = false; }
      this.refitWhenSettled = false;
      if (marksAt !== this.marksVersion) this.applyAttrs();
      if (this.marks?.focus) this.bringIntoView();
      if (this.afterSwap) { this.resolveFirst = this.afterSwap; this.afterSwap = null; }
      this.sigma.scheduleRender();
      this.stage = null;
      this.scheduleDeclutter();
      return true;
    };
    // a small view is built in this call; a big one in slices, one per frame
    if (model.nodes.length + model.edges.length <= STAGE_SMALL) {
      while (!stage.step(Number.POSITIVE_INFINITY)) { /* the simulation settles in a few ms at this size */ }
    } else if (!stage.step(ATTR_SLICE_MS)) this.kick();
    return done;
  }
  private afterSwap: (() => void) | null = null;

  /** Fit a frame to the nodes of the view: their median link becomes one spring length and their centre the origin. */
  private fitFrame(model: RenderModel): { k: number; cx: number; cy: number } {
    const lens: number[] = [];
    for (const e of model.edges) {
      const a = model.layout[e.src];
      const b = model.layout[e.dst];
      if (a && b) lens.push(Math.hypot(a[0] - b[0], a[1] - b[1]));
    }
    lens.sort((x, y) => x - y);
    const median = lens.length ? lens[Math.floor(lens.length / 2)]! : 0;
    const k = median > 0 ? Math.min(40, Math.max(0.02, PHYSICS.linkDistance / median)) : model.layoutScale;
    let cx = 0, cy = 0, n = 0;
    for (const node of model.nodes) {
      const p = model.layout[node.id];
      if (p) { cx += p[0]; cy += p[1]; n++; }
    }
    return { k, cx: n ? cx / n : 0, cy: n ? cy / n : 0 };
  }

  private positionFor(n: NodeChip, model: RenderModel): [number, number] {
    const p = model.layout[n.id];
    const f = this.lframe ?? (this.lframe = this.fitFrame(model));
    if (p) return [(p[0] - f.cx) * f.k, (p[1] - f.cy) * f.k];
    return seedPosition(n.id, 200);
  }

  private addNode(n: NodeChip, model: RenderModel, hide = false): void {
    if (this.graph.hasNode(n.id)) return;
    const live = this.sim?.sim.get(n.id);
    const [x, y] = live ? [live.x, live.y] : this.positionFor(n, model);
    if (hide) this.reveal.hide([n.id]);
    this.graph.addNode(n.id, { x, y: -y, size: 6, color: this.theme.node, label: n.text, vis: hide ? 'hidden' : 'visible' });
  }

  private addEdge(e: EdgeChip): void {
    this.graph.addDirectedEdgeWithKey(e.id, e.src, e.dst, {
      size: this.theme.linkWidth, ...edgeColours(e.type, this.theme.link),
    });
  }

  // ---- simulation ---------------------------------------------------------------------------------------------------

  /** Where the screen shows a node, in simulation space (y up). */
  private shownAt = (id: string): [number, number] | null => {
    if (!this.graph.hasNode(id)) return null;
    const a = this.graph.getNodeAttributes(id);
    return [a['x'] as number, -(a['y'] as number)];
  };

  private simEnv(model: RenderModel) {
    return {
      model, index: this.index, shownAt: this.shownAt,
      layoutAt: (n: NodeChip) => this.positionFor(n, model),
      aspect: this.roomAspect(),
    };
  }

  /**
   * The shape of the room fitCamera fits a picture in, its width over its height: the stage less the pads and the disc margin, with a label
   * as wide as the cap (a big view's widest label, before its nodes are drawn). On a phone, the zone the tool column leaves free (no node has
   * a name at rest). A big view's islands are packed in this shape (viewSim placeIslands). Undefined while the stage has no box.
   */
  private roomAspect(): number | undefined {
    const stage = this.el.getBoundingClientRect();
    const width = stage.right - stage.left, height = stage.bottom - stage.top;
    const tools = this.toolsReserve();
    const pads = this.currentPads([], LABEL_PAD_CAP);
    const zone = this.freeZone(width, tools);
    const w = (tools > 0 ? zone.right - zone.left : width - pads.left - pads.right) - 2 * MAX_DISC;
    const h = height - pads.top - pads.bottom - 2 * MAX_DISC;
    return w > 0 && h > 0 ? w / h : undefined;
  }

  /** Write the positions of the simulation that is running to the graph (all of it, or just `only`). */
  private writePositions(only?: string, force = false): void {
    const s = this.sim;
    if (!s) return;
    if (!force && s.quiet) return; // nodes a question added settle off screen and are shown once, at rest
    const g = this.graph;
    const sn = s.sim;
    if (only !== undefined) {
      const n = sn.get(only);
      if (n && g.hasNode(only)) { g.setNodeAttribute(only, 'x', n.x); g.setNodeAttribute(only, 'y', -n.y); }
    } else if (sn.nodes.length === g.order) {
      // the simulation covers the whole graph: one bulk update, one event for sigma
      g.updateEachNodeAttributes((id, a) => {
        const n = sn.get(id);
        if (n) { a['x'] = n.x; a['y'] = -n.y; }
        return a;
      }, { attributes: ['x', 'y'] });
    } else {
      for (const n of sn.nodes) {
        if (g.hasNode(n.id)) {
          g.setNodeAttribute(n.id, 'x', n.x);
          g.setNodeAttribute(n.id, 'y', -n.y);
        }
      }
    }
  }

  // ---- frame loop: runs only while something moves ---------------------------------------------------------------

  private kick(): void {
    if (this.halted) return;
    if (this.raf === 0) {
      // From rest the simulation clock starts now: the time the loop rested is not simulation time. From inside a frame the loop goes on and
      // the clock runs on from that frame's timestamp. Restarting it there lost each frame's own work, so the simulation got only a frame's
      // idle time: about 31 ticks a second instead of 60 at 1k, and at 60 frames a second a tick every second or third frame (EXPLORE-1K-PHYS).
      if (!this.inFrame) this.lastFrame = performance.now();
      this.raf = requestAnimationFrame((t) => this.frame(t));
    }
  }

  private frame(now: number): void {
    this.raf = 0;
    if (this.halted || this.destroyed) return;
    this.inFrame = true;
    try {
      this.frameBody(now);
      this.frameErrors = 0;
    } catch (err) {
      // a frame that throws ends the loop; the nodes held back for a settle that will not finish must not stay hidden
      console.error('graph frame failed', err);
      // a throw that comes back MAX_FRAME_ERRORS frames in a row is not going away: no more frames, and the user is told
      if (++this.frameErrors >= MAX_FRAME_ERRORS) {
        this.halted = true;
        // a call inside the failed frame may already have asked for the next one: it is cancelled, so the notice is sent once
        if (this.raf) cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.ev.onNotice?.(DRAW_FAILED_NOTICE);
      }
      this.releaseHeld();
    } finally {
      this.inFrame = false;
    }
  }

  /**
   * Make the picture whole after a throw, however little of the renderer still works: the simulation is no longer quiet, every queued
   * slice goes in (each in its own try), nothing stays held or fading, every node is visible, and the attributes are rewritten.
   */
  private releaseHeld(): void {
    try {
      if (this.sim) this.sim.quiet = false;
      while (this.queue.length) {
        const slice = this.queue.shift()!;
        try { this.refreshIds(slice()); } catch (err) { console.error('graph slice failed', err); }
      }
      this.reveal.clear();
      this.graph.forEachNode((id) => this.graph.setNodeAttribute(id, 'vis', 'visible'));
    } catch (err) {
      console.error('graph reveal failed', err);
    }
    try { this.applyAttrs(); } catch (err) { console.error('graph redraw failed', err); }
  }

  private frameBody(now: number): void {
    let active = false;
    if (this.stage) {
      if (this.stage.step(ATTR_SLICE_MS)) this.stage = null;
      else active = true;
    }
    if (this.queue.length && now - this.lastQueue > 30) {
      this.refreshIds(this.queue.shift()!());
      this.lastQueue = now;
      // the step's last slice is in: frame the whole picture now, while it springs into room, not only at rest. The step was framed on its
      // first slice, so the trees of the later ones were drawn off the stage until the refit at rest (EXPLORE-1K-PHYS). Not once the user
      // has moved the camera (refitWhenSettled is cleared then). A big step's islands start where they rest and do not grow as they settle,
      // so this frame is the one at rest: no headroom, no zoom back in at the end (EXPLORE-1K-PHYS-2; the earlier build framed a blooming disc 15% wider).
      if (this.queue.length === 0 && this.refitWhenSettled) this.fitCamera(true);
    }
    if (this.queue.length) active = true;
    // fixed timestep: the simulation advances 60 ticks per second of wall time while the frames keep up (at most 3 per frame). A frame
    // starts another tick only if it still fits in TICK_BUDGET_MS, judged by the tick it just ran: a 1,000-node tick (about 4 ms) runs
    // alone, so the frame stays inside its 16.7 ms and each frame moves the picture one even step, while a small view's cheap ticks still
    // catch up after a slow frame. Catching up 2 or 3 big ticks was what overran the frames at 1k (EXPLORE-1K-PHYS). A backlog that does
    // not fit is dropped: a big view settles a little slower in wall time instead of stuttering.
    // A frame runs the whole number of ticks NEAREST to the time it brings, and the remainder (up to half a tick either way) carries on. Cut
    // down to whole ticks, the frame times of a 60 Hz screen (16.6, 16.7, 16.8 ms in 0.1 ms steps round 16.667) ran no tick in a 16.6 ms
    // frame whenever the remainder was near 0 and two in the next: the picture stood still one frame and jumped two steps the next, in up to
    // 63% of the frames of a Focus settle at a steady 60 frames a second (EXPLORE-1K-PHYS-2, the Focus lag).
    this.acc += Math.min(100, Math.max(0, now - this.lastFrame));
    this.lastFrame = now;
    let steps = 0;
    let ticked = false;
    let full = false;
    let lastTick = 0;
    const frameStart = performance.now();
    const animated = this.sim && !this.sim.quiet ? this.sim : null;
    while (this.acc >= TICK_MS / 2 && steps < 3) {
      if (steps > 0 && performance.now() - frameStart + lastTick > TICK_BUDGET_MS) { full = true; break; }
      const t0 = performance.now();
      this.acc -= TICK_MS;
      steps++;
      if (animated?.sim.tick()) ticked = true;
      lastTick = performance.now() - t0;
    }
    if (steps === 3 || full || performance.now() - frameStart > TICK_BUDGET_MS) this.acc = 0;
    if (animated && !animated.sim.settled) active = true;
    if (steps === 0 && !active) this.acc = 0;
    if (active || ticked) this.writePositions();
    if (this.held && (active || ticked)) this.keepHeld(); // the camera follows the held centre node while the picture settles
    // nodes a question added (a highlight outside the view): settled in slices, written once. Moving them on screen tick by tick
    // cost 50 to 66 ms a frame at Focus in software rendering.
    if (this.sim?.quiet) {
      if (this.sim.sim.isHeld) { this.sim.sim.runFor(ATTR_SLICE_MS); active = true; } // held under reduced motion: the neighbours follow unseen, nothing is shown until it is let go
      else if (this.queue.length === 0 && settleQuietly(this.sim, ATTR_SLICE_MS)) { this.writePositions(undefined, true); this.revealAnswer(now); }
      else active = true;
    }
    // the picture has just come to rest (a step, a drag): its labels are placed again where it rests
    const moving = this.queue.length > 0 || (this.sim !== null && !this.sim.sim.settled);
    if (this.wasMoving && !moving) { this.namesAt = null; this.scheduleDeclutter(); }
    this.wasMoving = moving;
    if (this.refitWhenSettled && this.sim?.sim.settled && this.queue.length === 0) {
      this.refitWhenSettled = false;
      this.writePositions();
      this.fitCamera(true);
    }
    if (this.fitParallelWhenSettled && !moving) {
      this.fitParallelWhenSettled = false;
      this.bringIntoView();
    }
    if (this.reveal.fading) {
      this.refreshFading(now);
      if (this.reveal.fading) active = true;
    }
    if (this.runLights(now)) active = true;
    if (this.stepJob()) active = true;
    if (active) this.kick();
  }

  // ---- the nodes an answer added: hidden while they settle, then faded in ---------------------------------------------------

  /** The quiet settle is over and the positions are written: show the hidden nodes (a fade, none under reduced motion) and start their light. */
  private revealAnswer(now: number): void {
    const ids = this.reveal.show(now, !this.ev.reducedMotion);
    if (ids.length === 0) return;
    if (this.animateMarks && this.marks) {
      const only = new Set(ids);
      for (const id of ids) for (const e of this.graph.edges(id)) only.add(e);
      for (const [id, at] of lightTimes(this.marks, now, this.motion.stagger, only)) this.lit.set(id, at);
      this.kick();
    }
    this.refreshFading(now, ids);
    this.bringIntoView();
    this.scheduleDeclutter();
  }

  /** Rewrite the nodes that are fading in and the edges that appear when both ends are fully revealed. */
  private refreshFading(now: number, also: string[] = []): void {
    const touched = new Set<string>([...this.reveal.step(now), ...also]);
    for (const id of [...touched]) if (this.graph.hasNode(id)) for (const e of this.graph.edges(id)) touched.add(e);
    this.refreshIds(touched, now);
  }

  /** A light waits while its node (or an end of its edge) is hidden: it starts when the node appears. */
  private heldBack(id: string): boolean {
    if (this.reveal.hiddenCount === 0) return false;
    if (this.graph.hasNode(id)) return this.reveal.isHidden(id);
    if (this.graph.hasEdge(id)) return this.reveal.isHidden(this.graph.source(id)) || this.reveal.isHidden(this.graph.target(id));
    return false;
  }

  // ---- marks, highlight and the pulse ---------------------------------------------------------------------------------

  mark(marks: GraphMarks, animate: boolean): void {
    if (this.destroyed) return;
    this.marks = marks;
    this.fitParallelWhenSettled = false;
    this.marksVersion++;
    this.lit.clear();
    this.pulses.clear();
    const now = performance.now();
    this.animateMarks = animate && !this.ev.reducedMotion;
    if (this.animateMarks) for (const [id, at] of lightTimes(marks, now, this.motion.stagger)) this.lit.set(id, at);
    this.applyAttrs();
    if (this.lit.size) this.kick();
    // a first-view mark (bands false) is no answer: the picture is fitted whole, and again as it settles, so nothing is brought into view. Doing it
    // on a phone stage moved the camera to the chain while the islands were still seeds and cancelled the fit at rest (R2 item 2: the picture sat
    // 100 px left of the middle, off the stage's left edge)
    if (marks.bands !== false) this.bringIntoView();
    // an answer is on screen: the camera is the answer's from now on, so the fit that waits for the layout to settle does not move it. A first-view
    // mark (bands false: the ring and chain the whole set opens with) is no answer: the picture is still fitted as it settles
    if (marks.bands !== false && (marks.asked || [...marks.nodes.values()].some((v) => v.mark === 'lit' || v.glow !== null))) this.refitWhenSettled = false;
  }

  /** Switch pending lights on in order and animate each node's pulse. Returns true while anything is still going. */
  private runLights(now: number): boolean {
    if (this.lit.size === 0 && this.pulses.size === 0) return false;
    const touched = new Set<string>();
    for (const [id, at] of this.lit) {
      if (at <= now && !this.heldBack(id)) {
        this.lit.delete(id);
        if (this.graph.hasNode(id)) this.pulses.set(id, now);
        touched.add(id);
      }
    }
    for (const [id, t0] of this.pulses) {
      touched.add(id);
      if (now - t0 > this.motion.light) this.pulses.delete(id);
    }
    // only the nodes and edges that are lighting up are rewritten: a pulse frame costs the same on 50k nodes as on 50
    this.refreshIds(touched, now);
    return this.lit.size > 0 || this.pulses.size > 0;
  }

  // ---- attributes ------------------------------------------------------------------------------------------------------

  private applyNode(id: string, now: number, g: Graph = this.graph): void {
    const model = this.model!;
    const chip = this.index?.nodes.get(id);
    if (!chip || !g.hasNode(id)) return;
    let vis = this.marks?.nodes.get(id) ?? PLAIN_NODE;
    // a light that has not been reached yet shows as plain, so the chain lights in order
    if (this.lit.has(id)) vis = { mark: 'dim', glow: null };
    const focusView = model.step === 'focus';
    const a = nodeAttrs(chip, model.degrees.get(id) ?? 0, vis, this.hover, id, this.theme, {
      hoverDim: this.hoverDim(), asked: this.marks?.asked === id, kind: model.kinds?.get(id),
    });
    const t0 = this.pulses.get(id);
    const k = t0 === undefined ? 1 : 1 + 0.8 * (1 - Math.min(1, (now - t0) / this.motion.light)) ** 2;
    g.mergeNodeAttributes(id, {
      size: a.size * k, color: a.color, opacity: a.opacity * this.reveal.opacity(id, now), vis: this.reveal.isHidden(id) ? 'hidden' : 'visible', ring: a.ring, hole: a.hole,
      label: (a.labelVisibility === 'visible' ? undefined : this.cut.get(id)) ?? a.label,
      labelVis: this.labelVisOf(id, a.labelVisibility), labelPos: this.placed.get(id) ?? 'right', labelWant: a.labelVisibility,
      labelColor: a.labelColor, z: a.zIndex, halo: a.halo, haloPad: a.haloPad,
      haloBorder: a.haloBorder, haloBorderWidth: a.haloBorderWidth,
    });
  }

  /** What a hover does to the rest of this view (visuals.ts): strong in Focus and small views, soft in a big live view, none above it. */
  private hoverDim(): HoverDim {
    const m = this.model;
    return m ? hoverDimFor(m.nodes.length, m.step === 'focus') : 'strong';
  }

  /** Whether sigma draws a node's label: a forced one (hovered, lit, asked) always, any other only when the last placement pass drew it. */
  private labelVisOf(id: string, want: 'auto' | 'visible' | 'hidden'): 'visible' | 'hidden' {
    return want === 'visible' || this.placed.has(id) ? 'visible' : 'hidden';
  }

  private applyEdge(id: string, g: Graph = this.graph, now = performance.now()): void {
    const chip = this.index?.edges.get(id);
    if (!chip || !g.hasEdge(id)) return;
    let vis = this.marks?.edges.get(id) ?? PLAIN_EDGE;
    if (this.lit.has(id)) vis = { mark: 'dim', order: null };
    const a = edgeAttrs(chip, vis, this.hover, id, this.theme, this.hoverDim(), this.marks?.bands !== false);
    let hidden = false;
    if (this.reveal.hiddenCount > 0 || this.reveal.fading) {
      const [src, dst] = g.extremities(id);
      hidden = this.reveal.isHidden(src) || this.reveal.isHidden(dst) ||
        (this.reveal.fading && (this.reveal.opacity(src, now) < 1 || this.reveal.opacity(dst, now) < 1));
    }
    g.mergeEdgeAttributes(id, {
      size: a.size, ...edgeColours(chip.type, a.color),
      vis: hidden ? 'hidden' : 'visible', label: a.label, labelVis: this.ev.loopCaptions ? 'hidden' : a.labelVisibility,
      labelColor: a.labelColor, z: a.zIndex, depth: a.depth, labelBg: a.labelBackground, labelPad: a.labelPadding,
    });
  }

  /** Rewrite just these nodes, and the edges that touch them (a node's id is also a key for its pulse and its light). */
  private refreshIds(ids: Iterable<string>, now = performance.now()): void {
    if (!this.model) return;
    for (const id of ids) {
      if (this.graph.hasNode(id)) this.applyNode(id, now);
      else if (this.graph.hasEdge(id)) this.applyEdge(id, this.graph, now);
    }
  }

  /**
   * Rewrite every node and edge: the ones that matter first (lit, glowing, near the pointer), then the rest. A small graph is done
   * at once; a big one is spread over frames in slices of about 8 ms, so highlighting 50k nodes never freezes the page.
   */
  private applyAttrs(now = performance.now()): void {
    if (!this.model) return;
    const first = new Set<string>();
    if (this.marks) {
      for (const [id, v] of this.marks.nodes) if (v.mark === 'lit' || v.glow !== null) first.add(id);
      for (const [id, v] of this.marks.edges) if (v.mark === 'lit') first.add(id);
      if (this.marks.asked) first.add(this.marks.asked);
    }
    if (this.hover.node) {
      first.add(this.hover.node);
      for (const id of this.hover.near) first.add(id);
      for (const id of this.hover.nearEdges) first.add(id);
    }
    const nodes = this.graph.nodes();
    const edges = this.graph.edges();
    this.refreshIds(first, now);
    const rest: string[] = [];
    for (const id of nodes) if (!first.has(id)) rest.push(id);
    for (const id of edges) if (!first.has(id)) rest.push(id);
    if (rest.length <= SYNC_ATTR_LIMIT) {
      this.job = null;
      this.refreshIds(rest, now);
    } else {
      this.job = { ids: rest, at: 0 };
      this.kick();
    }
  }

  /** One slice of the background rewrite; true while it still has work. */
  private stepJob(): boolean {
    const job = this.job;
    if (!job) return false;
    const t0 = performance.now();
    const model = this.model;
    if (!model) { this.job = null; return false; }
    while (job.at < job.ids.length) {
      const end = Math.min(job.ids.length, job.at + 64);
      this.refreshIds(job.ids.slice(job.at, end));
      job.at = end;
      if (performance.now() - t0 > ATTR_SLICE_MS) break;
    }
    if (job.at >= job.ids.length) this.job = null;
    return this.job !== null;
  }

  private setHover(node: string | null): void {
    if (node === this.hover.node) return;
    this.ev.onHover?.(node);
    const before = this.hover;
    if (node === null || !this.index) {
      this.hover = NO_HOVER;
    } else {
      const near = new Set<string>();
      const nearEdges = new Set<string>();
      for (const e of this.index.incident.get(node) ?? []) {
        nearEdges.add(e.id);
        near.add(e.src === node ? e.dst : e.src);
      }
      this.hover = { node, near, nearEdges };
    }
    if (this.model && this.hoverDim() !== 'none') {
      this.applyAttrs(); // a live view: everything else dims (strong) or fades a little (soft), so every node is rewritten (a few ms)
    } else {
      // big view: the pointer's neighbourhood is emphasised, nothing else is touched
      const ids = new Set<string>([...(before.node ? [before.node] : []), ...before.near, ...before.nearEdges]);
      if (node) { ids.add(node); this.hover.near.forEach((i) => ids.add(i)); this.hover.nearEdges.forEach((i) => ids.add(i)); }
      this.refreshIds(ids);
    }
    // the hovered name is always drawn, in full; the other names (past the zoom threshold) make room for it
    if (this.model) this.placeNames();
  }

  // ---- selection, drag --------------------------------------------------------------------------------------------------

  private select(node: string | null): void {
    this.ev.onSelect?.(node);
  }

  /** d3's drag (physics.ts): the press pins the node, a pull past DRAG_SLOP_PX warms the engine and moves it, the release lets it go. */
  private press: { x: number; y: number; dragging: boolean } | null = null;

  private onDragStart(node: string): void {
    this.refitWhenSettled = false; // the reader is working on the picture: no fit at rest after the drag (D-39)
    if (this.sim?.quiet) { this.sim.quiet = false; this.writePositions(undefined, true); this.revealAnswer(performance.now()); } // a grab ends the quiet settle
    if (this.ev.reducedMotion && this.sim && !this.sim.quiet) this.sim.quiet = true; // reduced motion: shown once at rest, no wobble on screen
    const g = this.graph.getNodeAttributes(node), x = g['x'] as number, y = g['y'] as number;
    this.press = this.sim?.sim.get(node) ? { x, y, dragging: false } : null; // a live view only
    this.sim?.sim.pin(node, x, -y);
    this.kick();
  }

  /** In a live view the simulation takes the position; above the live threshold sigma moves the node itself. */
  private onDrag(node: string, pos: { x: number; y: number }): Record<string, unknown> {
    const s = this.sim, p = this.press;
    if (!s?.sim.get(node)) return { x: pos.x, y: pos.y };
    // a hand's click sends 1 to 3 px of moves, and sigma sends no click after 3 pointer events
    if (p && !p.dragging && Math.hypot(...diff(this.sigma.graphToViewport({ x: p.x, y: p.y }), this.sigma.graphToViewport(pos))) < DRAG_SLOP_PX) return {};
    if (p) p.dragging = true;
    if (this.ev.dragAlone) s.sim.pin(node, pos.x, -pos.y); // the Insights company box (D-83): the node alone, the engine left cold
    else s.sim.moveTo(node, pos.x, -pos.y);
    if (this.ev.dragAlone || (s.quiet && this.ev.reducedMotion)) { this.graph.setNodeAttribute(node, 'x', pos.x); this.graph.setNodeAttribute(node, 'y', pos.y); }
    this.kick();
    return {};
  }

  private onDragEnd(node: string): void {
    this.sim?.sim.release(node);
    this.kick();
    if (this.press && !this.press.dragging) this.select(node); // the pointer never left the click's reach: it was a click
  }

  // ---- camera ------------------------------------------------------------------------------------------------------------

  private bounds(ids?: string[]): { x0: number; x1: number; y0: number; y1: number } | null {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const each = (id: string) => {
      if (this.reveal.isHidden(id)) return; // a hidden node is not part of the picture yet
      const a = this.graph.getNodeAttributes(id);
      const x = a['x'] as number, y = a['y'] as number;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    };
    if (ids) ids.forEach((id) => this.graph.hasNode(id) && each(id)); else this.graph.forEachNode((id) => each(id));
    return x0 === Infinity ? null : { x0, x1, y0, y1 };
  }

  /**
   * Sigma keeps the extent of its nodes (autoRescale is off, so it is the viewport's size) and resets it to 1 x 1 whenever nodes are added, then
   * recomputes it at its next render. In that gap every conversion to the framed graph (which the camera's own x and y are in) is wrong, and a
   * camera set from it lands the picture off the stage (the lit chain off the left edge after an answer). So before the camera is converted or
   * set, a stale extent is brought up to date with one render, which is the frame that was already scheduled.
   */
  private settleSigma(): void {
    const dims = this.sigma.getDimensions();
    if (dims.width <= 0 || dims.height <= 0) return; // no box yet: sigma's render would throw for it
    const extent = this.sigma.getGraphDimensions();
    if (extent.width !== dims.width || extent.height !== dims.height) (this.sigma as unknown as { render(): void }).render(); // render is private in sigma's types, public at run time
  }

  /** `shift`: px the point should sit right of and below the middle of the stage (the padded box is not centred when the pads differ). */
  private cameraTo(cx: number, cy: number, ratio: number, animate: boolean, shift?: { dx: number; dy: number }): void {
    if (this.keepHeld()) return; // a framing Back handed over stays through every automatic move
    this.setCamera(cx, cy, ratio, animate, shift);
  }
  private setCamera(cx: number, cy: number, ratio: number, animate: boolean, shift?: { dx: number; dy: number }): void {
    this.settleSigma();
    const cam = this.sigma.getCamera();
    let f = this.sigma.graphToFramedGraph({ x: cx, y: cy });
    if (shift && (shift.dx !== 0 || shift.dy !== 0)) {
      // the camera that centres the point shows it at the middle; the camera that shows it `shift` px off the middle is centred on the
      // point that sits `shift` px the other way from the middle, as seen by the centred camera
      const { width, height } = this.sigma.getDimensions();
      f = this.sigma.viewportToFramedGraph({ x: width / 2 - shift.dx, y: height / 2 - shift.dy }, { cameraState: { x: f.x, y: f.y, ratio, angle: 0 } });
    }
    const target = { x: f.x, y: f.y, ratio };
    if (animate && !this.ev.reducedMotion) void cam.animate(target, { duration: this.motion.slow });
    else cam.setState(target);
  }

  /**
   * Whether a node's name is one the fit leaves room for: a forced one (lit, asked, hovered), except under the first view's marks on the whole set
   * (GraphMarks.askedNameOnly). That name is a mark, not an answer's: placeNames keeps it inside the stage on the side that has room, so it takes
   * none from the picture, which then fills the width the tool column leaves free (R2 item 2).
   */
  private nameAtFit(a: Record<string, unknown>): boolean {
    return a['labelWant'] === 'visible' && this.marks?.askedNameOnly !== true;
  }

  /**
   * The widest label the picture shows at its fit, in px: only a forced one (lit, asked, hovered), since no other node has text at rest (owner
   * ruling A); the names that come past the zoom threshold find their own room (placeNames keeps them inside the stage).
   */
  private widestLabel(ids?: Iterable<string>): number {
    let w = 0;
    const each = (id: string) => {
      if (!this.graph.hasNode(id)) return;
      const a = this.graph.getNodeAttributes(id);
      if (!this.nameAtFit(a)) return;
      w = Math.max(w, this.textWidth(String(a['label'] ?? '')));
    };
    if (ids) for (const id of ids) each(id); else this.graph.forEachNode((id) => each(id));
    return w;
  }

  /** Room round the nodes: under the floating controls (measured against the stage now) and beside the widest label. */
  private currentPads(ids?: Iterable<string>, widest?: number) {
    const stage = this.el.getBoundingClientRect();
    const controlsEl = this.el.parentElement?.querySelector('.graph-controls') ?? null;
    const rect = (r: Rect): Rect => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    // the run line is a chip floating just above the controls (runLine.css), outside the controls' own box: its band is covered like a sheet is
    const runEl = this.el.parentElement?.querySelector('.gc-run:not([data-empty])') ?? null;
    const runCover = runEl ? Math.max(0, stage.bottom - runEl.getBoundingClientRect().top) : 0;
    return fitPads(rect(stage), controlsEl ? rect(controlsEl.getBoundingClientRect()) : null, widest ?? this.widestLabel(ids), Math.max(this.cover, runCover), this.toolsReserve());
  }

  /**
   * On a phone the tools float in one column on the stage's right edge: how many px of the stage's right side they take (from the edge to the
   * column's left side, its own gap included), measured now. 0 above the phone breakpoint, where the controls sit bottom left, and when no
   * tool has a box yet.
   */
  private toolsReserve(): number {
    if (typeof matchMedia !== 'function' || !matchMedia(PHONE_MQ).matches) return 0;
    const stage = this.el.getBoundingClientRect();
    let left = Infinity;
    for (const sel of ['.gc-group', '.gc-list', '.gc-key']) {
      const r = this.el.parentElement?.querySelector(sel)?.getBoundingClientRect();
      if (r && r.right > r.left && r.bottom > r.top) left = Math.min(left, r.left);
    }
    return Number.isFinite(left) ? Math.max(0, stage.right - left) : 0;
  }

  /**
   * On a phone the count chip floats over the stage's top left (EXPLORE-1K-LABELS-2): px from the stage's top edge to the chip's bottom, measured
   * now; no label of a big view is placed above it. 0 when the chip has no box.
   */
  private countReserve(): number {
    const r = this.el.parentElement?.querySelector('.gc-count')?.getBoundingClientRect();
    if (!r || r.bottom <= r.top) return 0;
    return Math.max(0, r.bottom - this.el.getBoundingClientRect().top);
  }

  /** Each shown node's x and the width of its own label (0 when it shows none at the fit, see widestLabel): what the phone fit works from. */
  private extentNodes(ids?: Iterable<string>): ExtentNode[] {
    const out: ExtentNode[] = [];
    const each = (id: string) => {
      if (!this.graph.hasNode(id) || this.reveal.isHidden(id)) return;
      const a = this.graph.getNodeAttributes(id);
      out.push({ x: a['x'] as number, label: this.nameAtFit(a) ? this.textWidth(String(a['label'] ?? '')) : 0 });
    };
    if (ids) for (const id of ids) each(id); else this.graph.forEachNode((id) => each(id));
    return out;
  }

  /** The phone's free zone, in px from the stage's left edge: the stage without the tool column (and a little air at each end). */
  private freeZone(width: number, tools: number): { left: number; right: number } {
    return { left: LABEL_AIR, right: width - tools - LABEL_AIR };
  }

  private fitCamera(animate: boolean): void {
    const b = this.bounds();
    if (!b) return;
    const { width, height } = this.sigma.getDimensions();
    const pads = this.currentPads();
    const tools = this.toolsReserve();
    if (tools > 0) {
      // phone: fit on each node's own extent (disc plus its own label), then centre that in the zone the tool column leaves free
      const zone = this.freeZone(width, tools);
      const nodes = this.extentNodes();
      const ratio = Math.max(extentRatio(nodes, width, zone, MAX_DISC), fitRatio({ w: 0, h: b.y1 - b.y0 }, width, height, pads, MAX_DISC));
      this.fittedRatio = ratio;
      this.namesAt = null;
      this.cameraTo((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, ratio, animate, { dx: extentDx(nodes, ratio, width, zone, MAX_DISC), dy: fitOffset(pads).dy });
      return;
    }
    const ratio = fitRatio({ w: b.x1 - b.x0, h: b.y1 - b.y0 }, width, height, pads, MAX_DISC);
    this.fittedRatio = ratio;
    this.namesAt = null;
    this.cameraTo((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, ratio, animate, fitOffset(pads));
  }

  /**
   * An answer is marked: the nodes it lights and the company it asked about must be on screen. When they all are, the camera stays
   * where it is (the picture does not move under the reader's eyes); when one is out, the camera moves just far enough to hold them all,
   * with a closer fit allowed when the labels of parallel answer links need room.
   */
  private bringIntoView(): void {
    if (this.userCamera || this.stickyPick) return;
    if (this.marks?.keepCamera) return; // OWNER-983: a hover on a report line lights what is on screen where the camera is, whoever asks (mark, a reveal, a swap)
    const m = this.marks;
    if (!m) return;
    const want = new Set<string>();
    for (const [id, v] of m.nodes) if (v.mark === 'lit' || v.glow !== null) want.add(id);
    if (m.asked) want.add(m.asked);
    const ids = [...want].filter((id) => this.graph.hasNode(id) && !this.reveal.isHidden(id));
    if (ids.length === 0) return;
    this.settleSigma();
    const { width, height } = this.sigma.getDimensions();
    const pads = this.currentPads(ids);
    const tools = this.toolsReserve();
    const needsLabelRoom = this.parallelLabelsNeedRoom(m, width - tools);
    if (needsLabelRoom && (this.queue.length > 0 || this.sim?.sim.settled === false)) {
      // Fit the final positions. Zooming in while the pair still moves can send a label off screen.
      this.fitParallelWhenSettled = true;
      return;
    }
    const air = 16;
    const inside = ids.every((id) => {
      const a = this.graph.getNodeAttributes(id);
      const p = this.sigma.graphToViewport({ x: a['x'] as number, y: a['y'] as number });
      const label = a['labelWant'] !== 'visible' ? 0 : this.textWidth(String(a['label'] ?? '')) + 6;
      return p.x - MAX_DISC >= air && p.x + MAX_DISC + label <= width - air - tools && p.y - MAX_DISC >= air && p.y + MAX_DISC <= height - pads.bottom;
    });
    if (inside && !needsLabelRoom) return;
    const b = this.bounds(ids);
    if (!b) return;
    this.refitWhenSettled = false;
    const cameraRatio = needsLabelRoom ? 0 : this.sigma.getCamera().ratio;
    const minRatio = needsLabelRoom ? 0.05 : 0.3;
    if (tools > 0) {
      const zone = this.freeZone(width, tools);
      const nodes = this.extentNodes(ids);
      const ratio = Math.max(cameraRatio, extentRatio(nodes, width, zone, MAX_DISC), fitRatio({ w: 0, h: b.y1 - b.y0 }, width, height, pads, MAX_DISC, minRatio));
      this.cameraTo((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, ratio, true, { dx: extentDx(nodes, ratio, width, zone, MAX_DISC), dy: fitOffset(pads).dy });
      return;
    }
    const ratio = Math.max(cameraRatio, fitRatio({ w: b.x1 - b.x0, h: b.y1 - b.y0 }, width, height, pads, MAX_DISC, minRatio));
    this.cameraTo((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, ratio, true, fitOffset(pads));
  }

  /** A world view can fit both endpoints while leaving their strokes only a few pixels long. */
  private parallelLabelsNeedRoom(marks: GraphMarks, width: number): boolean {
    if (marks.bands === false) return false;
    const pairs = new Map<string, string>();
    for (const [id, state] of marks.edges) {
      if (state.mark !== 'lit') continue;
      const edge = this.index?.edges.get(id);
      if (!edge?.text || edge.src === edge.dst) continue;
      const pair = edge.src < edge.dst ? `${edge.src}\0${edge.dst}` : `${edge.dst}\0${edge.src}`;
      const other = pairs.get(pair);
      if (other === undefined) { pairs.set(pair, edge.text); continue; }
      const a = this.screenPos(edge.src);
      const b = this.screenPos(edge.dst);
      const need = Math.min(width * 0.75, Math.max(this.textWidth(other), this.textWidth(edge.text)) + 48);
      if (a && b && Math.hypot(a.x - b.x, a.y - b.y) < need) return true;
    }
    return false;
  }

  setCover(px: number): void { this.cover = Number.isFinite(px) ? Math.max(0, px) : 0; }
  setResizing(on: boolean): void {
    if (this.destroyed || this.resizing === on) return;
    if (on) { this.resizing = true; this.finishingResize = false; return; }
    this.resizing = false;
    this.finishingResize = true;
    const finish = () => {
      this.finishingResize = false;
      if (!this.userCamera && this.model) this.fitCamera(!this.ev.reducedMotion);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(finish); else finish();
  }
  fit(): void { if (this.destroyed) return; this.refitWhenSettled = false; this.userCamera = false; this.stickyPick = false; this.held = null; this.fitCamera(true); }
  camera(): CameraState {
    const { x, y, ratio, angle } = this.sigma.getCamera().getState();
    return { x, y, ratio, angle };
  }
  holdCamera(hold: CameraHold): void {
    if (this.destroyed) return;
    this.held = { ...hold };
    this.keepHeld();
  }
  /** Frames the held centre node (where it was on the stage, at the held zoom) when its picture is the one on screen; true when it did. */
  private keepHeld(): boolean {
    const h = this.held;
    if (!h || this.model?.focus !== h.focus || !this.graph.hasNode(h.focus) || this.reveal.isHidden(h.focus)) return false;
    this.cancelCameraAnimation();
    const a = this.graph.getNodeAttributes(h.focus);
    const { width, height } = this.sigma.getDimensions();
    this.setCamera(a['x'] as number, a['y'] as number, h.ratio, false, { dx: h.x - width / 2, dy: h.y - height / 2 });
    return true;
  }
  zoomBy(factor: number): void {
    if (this.destroyed) return;
    this.refitWhenSettled = false;
    this.userCamera = true;
    this.held = null;
    const cam = this.sigma.getCamera();
    const target = { ratio: cam.getBoundedRatio(cam.ratio / factor) };
    if (this.ev.reducedMotion) cam.setState(target); else void cam.animate(target, { duration: this.motion.move });
  }
  zoomTo(id: string): void {
    if (this.destroyed || !this.graph.hasNode(id)) return;
    this.held = null;
    this.refitWhenSettled = false;
    this.userCamera = true;
    this.stickyPick = true;
    (this.sigma.getCamera() as unknown as { cancelAnimation?: () => void }).cancelAnimation?.();
    const a = this.graph.getNodeAttributes(id);
    this.cameraTo(a['x'] as number, a['y'] as number, Math.min(this.sigma.getCamera().ratio, 0.7), true);
  }
  screenPos(id: string): { x: number; y: number } | null {
    if (this.destroyed || !this.graph.hasNode(id) || this.reveal.isHidden(id)) return null; // a hidden node sits at its seed spot: nothing to aim at yet
    const a = this.graph.getNodeAttributes(id);
    const p = this.sigma.graphToViewport({ x: a['x'] as number, y: a['y'] as number });
    return { x: p.x, y: p.y };
  }

  // ---- theme, cleanup ---------------------------------------------------------------------------------------------------

  private watchTheme(): void {
    const doc = this.el.ownerDocument;
    const reread = () => { this.theme = readDocumentTheme(doc, this.el); this.applyAttrs(); };
    const mo = new MutationObserver(reread);
    mo.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    this.observers.push(() => mo.disconnect());
    for (const q of ['(prefers-color-scheme: dark)', '(prefers-contrast: more)', '(forced-colors: active)']) {
      const m = matchMedia(q);
      m.addEventListener('change', reread);
      this.observers.push(() => m.removeEventListener('change', reread));
    }
  }

  // ---- label placement on the screen ---------------------------------------------------------------------------------------------

  private scheduleDeclutter(again = false): void {
    if (this.destroyed) return;
    if (this.labelTimer !== null) clearTimeout(this.labelTimer);
    this.labelTimer = setTimeout(() => this.declutter(), again ? 60 : 120);
  }

  /** The width of a label's text on the screen, px. */
  private textWidth(text: string): number {
    let w = this.textWidths.get(text);
    if (w === undefined) {
      this.measure ??= this.el.ownerDocument.createElement('canvas').getContext('2d');
      if (this.measure) this.measure.font = LABEL_FONT_CANVAS;
      w = this.measure ? this.measure.measureText(text).width : text.length * 7;
      this.textWidths.set(text, w);
    }
    return w;
  }

  /** Sigma fades text when the arrow leaves too little room for it. Place the Insights loop's band text near the links in screen pixels. */
  private drawLoopCaptions(): void {
    const g = this.graph;
    const edges = g.filterEdges((_id, a) => Boolean(a['label']) && a['vis'] === 'visible');
    if (edges.length > 0 && this.loopCaptionContext === undefined) {
      const layer = this.sigma.createCanvas('loop-captions', {
        style: { inset: '0', width: '100%', height: '100%', pointerEvents: 'none' },
      });
      this.loopCaptionContext = layer.getContext('2d');
    }
    const ctx = this.loopCaptionContext;
    if (!ctx || this.destroyed) return;
    const { width, height } = this.sigma.getDimensions();
    const dpr = this.el.ownerDocument.defaultView?.devicePixelRatio ?? 1;
    const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr);
    if (ctx.canvas.width !== pixelWidth) ctx.canvas.width = pixelWidth;
    if (ctx.canvas.height !== pixelHeight) ctx.canvas.height = pixelHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (edges.length === 0) return;

    // The Insights stage extends above its visible box. Keep captions inside the clipped area.
    const stage = this.el.getBoundingClientRect();
    const panel = this.el.parentElement?.getBoundingClientRect?.();
    const clipTop = Math.max(0, (panel?.top ?? stage.top) - stage.top);
    const pad = 3;
    const row = LABEL_HEIGHT + 2 * pad;
    if (width <= 4 * pad || height - clipTop < row + 2 * pad) return;
    ctx.font = LABEL_FONT_CANVAS;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const occupied: Box[] = [];
    const points = new Map<string, { x: number; y: number }>();
    g.forEachNode((id, a) => {
      const p = this.screenPos(id);
      if (!p) return;
      points.set(id, p);
      const r = this.sigma.scaleSize(a['size']);
      const halo = a['halo'] === 'visible' ? a['haloPad'] + a['haloBorderWidth'] : 0;
      const safe = r + halo + pad;
      occupied.push([p.x - safe, p.x + safe, p.y - safe, p.y + safe]);
      if (a['labelVis'] === 'visible' && a['label']) {
        occupied.push(labelBox({ ...p, r, w: this.textWidth(a['label']) }, a['labelPos']));
      }
    });

    for (const id of edges) {
      const [src, dst] = g.extremities(id);
      const a = points.get(src), b = points.get(dst);
      if (!a || !b) continue;
      const text = g.getEdgeAttribute(id, 'label') as string;
      const edge = this.sigma.getEdgeDisplayData(id) as { curvature?: number } | undefined;
      // At the midpoint of Sigma's quadratic arc, half the control point's perpendicular offset remains.
      const bend = (edge?.curvature ?? 0) / 2;
      const x = (a.x + b.x) / 2 + (b.y - a.y) * bend;
      const y = (a.y + b.y) / 2 - (b.x - a.x) * bend;
      if (x < 0 || x > width || y < clipTop || y > height) continue;
      const textWidth = Math.min(this.textWidth(text), width - 4 * pad);
      const halfHeight = row / 2;
      const rows = [y, y - row, y + row, y - 2 * row, y + 2 * row, y - 3 * row, y + 3 * row, clipTop, height];
      const line = [{ x1: a.x, y1: a.y, x2: x, y2: y }, { x1: x, y1: y, x2: b.x, y2: b.y }];
      let rect: Box | undefined;
      // Try the full width first. A tight fit can give up a little width while keeping the whole caption.
      for (const scale of [1, 0.9, 0.8]) {
        const halfWidth = textWidth * scale / 2 + pad;
        const placements = rows.flatMap((candidate) => {
          const cy = Math.max(clipTop + pad + halfHeight, Math.min(height - pad - halfHeight, candidate));
          return [x, halfWidth + pad, width - halfWidth - pad].map((candidateX): Box => {
            const cx = Math.max(pad + halfWidth, Math.min(width - pad - halfWidth, candidateX));
            return [cx - halfWidth, cx + halfWidth, cy - halfHeight, cy + halfHeight];
          });
        }).filter((p) => !occupied.some((other) => boxesOverlap(p, other)));
        rect = placements.find((p) => line.every((s) => !segmentHitsBox(s, p))) ?? placements[0];
        if (rect) break;
      }
      if (!rect) continue;
      occupied.push(rect);
      const captionWidth = rect[1] - rect[0];
      ctx.fillStyle = this.theme.well;
      ctx.fillRect(rect[0], rect[2], captionWidth, row);
      ctx.fillStyle = this.theme.liveText;
      ctx.fillText(text, (rect[0] + rect[1]) / 2, rect[2] + halfHeight, captionWidth - 2 * pad);
    }
  }

  /** The camera has stopped (or the picture came to rest, or the look changed): the labels are placed again on the screen as it is now. */
  private declutter(): void {
    this.labelTimer = null;
    if (this.destroyed || !this.model || this.stage) return;
    this.placeNames();
  }

  // ---- names: none at rest, every one in view past the zoom threshold (EXPLORE-1K-LABELS-3, owner ruling A item 1) ------------------------

  /** A new view: nothing is placed yet, and its threshold is worked out again once it is fitted. */
  private resetNames(): void {
    this.placed = new Map();
    this.cut = new Map();
    this.namesAt = null;
  }

  /**
   * The camera ratio at or below which every node in view is named (see NAMES_SPACING), or null before the first fit. Worked out once per fit and
   * per rest from where the nodes are: the median gap from a drawn node to its nearest neighbour, in px at camera ratio 1.
   */
  namesRatio(): number | null {
    const fitted = this.fittedRatio;
    if (fitted === null) return null;
    if (this.namesAt !== null) return this.namesAt;
    const pts: { x: number; y: number }[] = [];
    this.graph.forEachNode((_id, a) => {
      if (a['vis'] === 'hidden') return;
      pts.push(this.sigma.graphToViewport({ x: a['x'] as number, y: a['y'] as number }));
    });
    const gap = medianNearest(pts) * this.sigma.getCamera().ratio;
    const byGap = gap > 0 ? gap / NAMES_SPACING : fitted / NAMES_MIN_ZOOM;
    this.namesAt = Math.min(fitted / NAMES_MIN_ZOOM, byGap);
    return this.namesAt;
  }

  /**
   * Place the labels on the screen now (labels.ts placeEvery). Below the zoom threshold only a forced label (the hovered node, a lit one, the
   * asked company) is offered; past it, every node whose centre is in view is offered too, and every offered label is drawn: on the first side of
   * its node clear of the other labels, nodes and links, its full name first and then shorter cuts with an ellipsis; never dropped. In view means
   * inside the stage less what the controls (and a page sheet) cover at its bottom, and on a phone the tool column at its right and the count
   * chip over its top. Rank: forced, then the hovered node's neighbours, then by links (ties by id).
   */
  private placeNames(): void {
    const model = this.model;
    if (!model) return;
    const { width: W, height: H } = this.sigma.getDimensions();
    if (W <= 0 || H <= 0) return;
    const g = this.graph;
    const tools = this.toolsReserve();
    // the air over the controls keeps names off them; where nothing covers the stage's bottom (a phone) names may reach its edge
    const bottom = this.currentPads([], 0).bottom;
    const bounds: [number, number, number, number] = [0, W - tools, tools > 0 ? this.countReserve() : 0, H - (bottom > CONTROLS_AIR ? bottom : 0)];
    // on a phone a node is in view for its name once a name beside it fits between the count chip and the stage's bottom edge
    const inset = tools > 0 ? LABEL_HEIGHT / 2 : 0;
    const at = this.namesRatio();
    const on = at !== null && this.sigma.getCamera().ratio <= at;
    const pos = new Map<string, { x: number; y: number }>();
    const discs: Disc[] = [];
    const margin = 40;
    const items: EveryItem[] = [];
    const forms = new Map<string, string[]>();
    g.forEachNode((id, a) => {
      if (a['vis'] === 'hidden') return;
      const p = this.sigma.graphToViewport({ x: a['x'] as number, y: a['y'] as number });
      if (p.x < -margin || p.x > W + margin || p.y < -margin || p.y > H + margin) return;
      pos.set(id, p);
      const r = this.sigma.scaleSize(a['size'] as number);
      discs.push({ id, x: p.x, y: p.y, r });
      const forced = a['labelWant'] === 'visible';
      const text = this.index?.nodes.get(id)?.text ?? String(a['label'] ?? '');
      if (!text) return;
      if (forced) {
        if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) return;
      } else if (!on || a['labelWant'] !== 'auto' || p.x < bounds[0] || p.x > bounds[1] || p.y < bounds[2] + inset || p.y > bounds[3] - inset) return;
      const f = forced ? [text] : shortForms(text);
      forms.set(id, f);
      const degree = model.degrees.get(id) ?? 0;
      const priority = forced ? 1e7 + degree : this.hover.near.has(id) ? 1e6 + degree : degree;
      items.push({ id, x: p.x, y: p.y, r, widths: f.map((t) => this.textWidth(t)), priority, forced });
    });
    const edges: Segment[] = [];
    g.forEachEdge((_e, _a, s, t) => {
      const p = pos.get(s), q = pos.get(t);
      if (!p || !q) return;
      if (Math.max(p.x, q.x) < 0 || Math.min(p.x, q.x) > W || Math.max(p.y, q.y) < 0 || Math.min(p.y, q.y) > H) return;
      edges.push({ x1: p.x, y1: p.y, x2: q.x, y2: q.y });
    });
    // 3 px of air round each label: sigma centres its text a little differently than the estimate
    const picks = placeEvery(items, { edges, discs, pad: 3, bounds });
    const next = new Map<string, LabelSide>();
    const nextCut = new Map<string, string>();
    for (const [id, p] of picks) {
      next.set(id, p.side);
      if (p.form > 0) nextCut.set(id, forms.get(id)![p.form]!);
    }
    const before = this.placed, beforeCut = this.cut;
    this.placed = next;
    this.cut = nextCut;
    const changed = new Set<string>();
    for (const [id, side] of next) if (before.get(id) !== side || beforeCut.get(id) !== nextCut.get(id)) changed.add(id);
    for (const id of before.keys()) if (!next.has(id)) changed.add(id);
    for (const id of changed) {
      if (!g.hasNode(id)) continue;
      const want = g.getNodeAttribute(id, 'labelWant') as 'auto' | 'visible' | 'hidden';
      const text = this.index?.nodes.get(id)?.text ?? String(g.getNodeAttribute(id, 'label') ?? '');
      g.mergeNodeAttributes(id, { labelVis: this.labelVisOf(id, want), labelPos: next.get(id) ?? 'right', label: (want === 'visible' ? undefined : nextCut.get(id)) ?? text });
    }
  }

  private destroyed = false;
  private resizing = false;
  private finishingResize = false;

  /**
   * Idempotent, and the first thing that happens on a page change: nothing may reach sigma after this. Observers go first (a stage that
   * collapses reports a size of 0, and sigma throws for that), then the timers and the frame loop, the held work and the lights, then
   * sigma (which also stops the camera animation).
   */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const off of this.observers) off();
    this.observers = [];
    if (this.labelTimer !== null) clearTimeout(this.labelTimer);
    this.labelTimer = null;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.halted = true;
    if (this.stage) this.stage.cancelled = true;
    this.stage = null;
    this.queue = [];
    this.job = null;
    this.lit.clear();
    this.pulses.clear();
    this.sim = null;
    this.resolveFirst = null;
    this.afterSwap = null;
    this.sigma.kill();
    this.graph.clear();
  }
}
