import type { EdgeChip, NodeChip, Sync } from '../contracts/ui';
import type { GraphData } from '../backend/types';
import type { GraphMarks } from './graphState';
import type { NodeKind } from './kinds';
import type { ViewPlan } from './relatePlan';
import type { GraphPhase } from './runLine';
import type { RingedChain, SizeStep } from './sizes';

/** The camera: where it looks (sigma's framed-graph units), its zoom ratio and its angle. */
export interface CameraState { x: number; y: number; ratio: number; angle: number }
/** BACK-951: a framing held on a picture's centre node: the camera's zoom ratio, and the px on the stage where that node is drawn. */
export interface CameraHold { focus: string; ratio: number; x: number; y: number }

/** What the graph view produces, plus the size control and two events the Explore page needs. */
export interface GraphView {
  mount(el: HTMLElement): void;
  setData(data: GraphData): void;
  apply(sync: Sync): void;
  zoomTo(id: string): void;
  screenPos(id: string): { x: number; y: number } | null;
  destroy(): void;
  /** Focus, 1k, 10k or All. Growing keeps every node in place. */
  setSize(step: SizeStep, focus?: string | null): void;
  getSize(): SizeStep;
  /** `webgl` when WebGL 2 is there, `list` when it is not, `idle` before mount. */
  readonly mode: 'webgl' | 'list' | 'idle';
  /** Resolves when the first picture of the current data is on screen (time to first interactive graph). */
  readonly ready: Promise<void>;
  /** Counts of the loaded world and of what is on screen now. */
  counts(): GraphCounts;
  /** Zoom in or out by a factor, or fit the whole view. */
  zoomBy(factor: number): void;
  fit(): void;
  /** Suppress camera fitting while the graph lane is being resized. */
  setResizing?(on: boolean): void;
  /** Px of the stage's bottom edge that something the page lays over it (a bottom sheet) hides: the next fit and the next answer keep the nodes above it. 0 = none. */
  setCover(px: number): void;
  /** BACK-951: the framing of the picture on screen, held on its centre node. null with no camera (the list, or before the first picture). */
  cameraHold?(): CameraHold | null;
  /**
   * BACK-951: hold a framing for the picture centred on `hold.focus` (Back in the Trace pane): that node where it was on the stage, at the same
   * zoom. Set now if that picture is on screen, else when it comes; the camera follows the node while the picture settles and keeps the framing
   * through every automatic move, until the reader moves the camera, asks for a fit or zoom, or the picture moves on to another centre. The
   * camera only: no node is moved.
   */
  holdCamera?(hold: CameraHold): void;
  /**
   * Where the ids come from (RELATE-DESIGN sec 3.2): with a source, a new focus or size step waits at most 300 ms for its plan and draws the
   * plan's ids; without one (none, slow, failed, null, for another focus) the page picks them as before. A source set after the first paint is
   * asked for the view on screen: the same ids change nothing but `by`, other ids keep the page picture and count a mismatch. null: the page.
   */
  setSource(src: ViewSource | null): void;
}

/** R1 S7: what Relate read in this tab for a pinned company card: its controlling links (`company_control` rows with a link) and the engine ms. */
export interface CardRead { controllers: number; ms: number }

/** A ready Relate source for graph plans and the pinned company card. */
export interface ViewSource {
  plan(focus: string, step: SizeStep): Promise<ViewPlan | null>;
  card?(id: string): Promise<CardRead | null>;
}

export interface GraphCounts {
  loaded: { nodes: number; edges: number }; shown: { nodes: number; edges: number }; step: SizeStep;
  /** The node the picture is centred on (the asked one, else the default focus). The view always sets it. */
  focus?: string | null;
  /** What picked the ids on screen: `relate_tab` ONLY when they are that focus and step's plan; anything else is `page`. Absent = page. */
  by?: 'page' | 'relate_tab';
  /** Plans that came back with other ids than the page picture on screen, or naming ids the page lacks (counts only, kept in the tab, never sent anywhere). */
  mismatches?: number;
  /**
   * Set ONLY while `by` is `relate_tab`, and then from the plan behind the picture on screen (ViewPlan.ms, .queries, .reads): the engine ms
   * and count of the Relate queries that ran for THIS picture, in this run. Absent with `page` (no plan, or a late, stale, null, failed, dropped
   * or mismatched one): the line then shows no Relate time. Never read a time from the source; read it here.
   */
  ms?: number;
  queries?: number;
  reads?: 'ran' | 'cached';
  /**
   * R3b: set ONLY while `by` is `relate_tab`: how many of the nodes on screen the plan picked (its Focus ids, or the step's prefix of its
   * order). An answer can add nodes the plan did not pick (selectView `include`), so this can be less than `shown.nodes`. The run line's number.
   */
  picked?: number;
  /** Of the nodes added to the plan's pick, how many are direct neighbours rather than named results. */
  addedNeighbours?: number;
  /**
   * Set ONLY while the first view's ring and lit chain are on screen at the whole set (the 1k step, nothing asked, the default centre): the ringed
   * company and the owner at the end of its lit chain, which the picture does not name (it names the ringed company alone). The run line says it.
   */
  ringed?: RingedChain;
}

/**
 * R3b: what Explore hands the graph about Relate in this tab (pages/explore/useGraphSource.ts): the source while Relate is ready (else null),
 * the phase for the run line, and the starter for the line's Start button (only where Relate did not start by itself). The graph never
 * starts Relate on its own: it only calls `onStart` when the visitor presses that button.
 */
export interface GraphRelate { source: ViewSource | null; phase: GraphPhase; onStart: (() => void) | null }

export interface GraphEvents {
  /** A node was clicked (id) or the empty stage was (null). `how`: a list row opened with the keyboard says so (the card then takes focus). */
  onSelect?(id: string | null, how?: 'pointer' | 'keyboard'): void;
  /** A link was clicked. */
  onSelectEdge?(id: string): void;
  /** The pointer is over a node (id) or left it (null). */
  onHover?(id: string | null): void;
  /** The shown set changed (size step, new data). */
  onCounts?(c: GraphCounts): void;
  /** The graph is showing marks from an answer. */
  onAnswerMarks?(shown: boolean): void;
  /** How many nodes the picture draws lit now (an answer's, or the first view's chain); a hover's light-only marks do not change it. The stage's text alternative says it. */
  onLit?(count: number): void;
  /** The picture could not be kept up (text to show), or it can again (null). */
  onNotice?(text: string | null): void;
}

/** What a renderer is told to draw. `nodes` come in streaming order; `positions` hold the layout for every node of the view. */
export interface RenderModel {
  nodes: NodeChip[];
  edges: EdgeChip[];
  layout: Record<string, [number, number]>;
  degrees: Map<string, number>;
  /** Layout units to px: one precomputed layout unit times this is a pixel in the world. */
  layoutScale: number;
  step: SizeStep;
  focus: string | null;
  /** The kind of each node (kinds.ts), worked out from the links of the whole data; a node it lacks takes the kind its label allows. */
  kinds?: ReadonlyMap<string, NodeKind>;
  /** False for reduced motion: final positions, no streaming, no simulation animation. */
  animate: boolean;
  /**
   * True when a question's answer caused this redraw: nodes it adds to a view at rest settle off screen (in slices) and are drawn
   * once, at rest. Absent for a size step, whose new nodes spring into room on screen.
   */
  quiet?: boolean;
}

export interface Renderer {
  /** Draws the model; the promise (if any) resolves when it is on screen. */
  show(model: RenderModel): void | Promise<void>;
  mark(marks: GraphMarks, animate: boolean): void;
  zoomTo(id: string): void;
  zoomBy(factor: number): void;
  fit(): void;
  setResizing?(on: boolean): void;
  /** See GraphView.setCover. A renderer with no camera (the list) leaves it out. */
  setCover?(px: number): void;
  /** See GraphView.camera and holdCamera. A renderer with no camera (the list) leaves them out. */
  camera?(): CameraState;
  holdCamera?(hold: CameraHold): void;
  screenPos(id: string): { x: number; y: number } | null;
  destroy(): void;
}

export type RendererFactory = (el: HTMLElement, events: GraphEvents & { reducedMotion: boolean }) => Renderer;
