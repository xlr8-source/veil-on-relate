// The graph view: one controller over a renderer. It owns the loaded data, the size step and the last sync, and decides which
// renderer runs: sigma (WebGL 2, loaded on demand because sigma touches WebGL2RenderingContext when it is imported) or the list.
import type { Sync } from '../contracts/ui';
import type { GraphData } from '../backend/types';
import { ListRenderer, hasWebGL2 } from './fallback';
import { ensureLabelFont } from './labelFont';
import { EMPTY_SYNC, computeState, undim } from './graphState';
import { nodeKinds } from './kinds';
import { indexGraph, type GraphIndex } from './logic';
import { PHYSICS } from './physics';
import type { ViewPlan } from './relatePlan';
import { STEP_TARGET, clusterOrder, defaultFocus, firstView, selectView, type RingedChain, type SizeStep } from './sizes';
import type { GraphCounts, GraphEvents, GraphView, Renderer, RenderModel, RendererFactory, ViewSource } from './types';

export interface ViewOptions extends GraphEvents {
  /** WebGL 2 present? Defaults to a real probe of the page. Tests pass a fake. */
  probe?: () => boolean;
  /** Loads the sigma renderer. Defaults to the dynamic import. Tests pass a fake. */
  loadRenderer?: () => Promise<RendererFactory>;
  reducedMotion?: () => boolean;
  initialSize?: SizeStep;
}

/** Layout units to px: the median link of the precomputed layout becomes one spring length. */
export function layoutScale(data: GraphData): number {
  const lens: number[] = [];
  for (const e of data.edges) {
    const a = data.layout[e.src];
    const b = data.layout[e.dst];
    if (a && b) lens.push(Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  if (lens.length === 0) return 1;
  lens.sort((x, y) => x - y);
  const median = lens[Math.floor(lens.length / 2)]!;
  return Math.min(8, Math.max(0.05, PHYSICS.linkDistance / Math.max(1, median)));
}

/** How long a new focus or size step waits for Relate's plan before the page picks the ids (Orbit Q4, RELATE-DESIGN sec 3.2). */
export const PLAN_WAIT_MS = 300;
/** How long the check of the picture already on screen waits for Relate's plan. It never draws, so a long wait costs nothing; a starved main thread (the page graph now draws at once) misses 300 ms and the run line would stay on the page words for good. */
const VERIFY_WAIT_MS = 5000;

/**
 * The source's plan, or null when it is not in within `ms`, fails, or the call throws. A plan that comes later is dropped. `onStop` is handed
 * a function that ends the wait at once with null: a request made moot by a newer one (or new data) does not hold the chain for its 300 ms.
 */
function planWithin(src: ViewSource, focus: string, step: SizeStep, ms: number, onStop: (stop: () => void) => void): Promise<ViewPlan | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    const done = (p: ViewPlan | null) => { clearTimeout(timer); resolve(p); };
    onStop(() => done(null));
    try { src.plan(focus, step).then((p) => done(p ?? null), () => done(null)); } catch { done(null); }
  });
}

/** A plan the view may draw for this focus and step: Relate's, for exactly this focus, with ids for this step. */
const fits = (p: ViewPlan | null, focus: string, step: SizeStep): p is ViewPlan =>
  p !== null && typeof p === 'object' && p.by === 'relate_tab' && p.focus === focus && Array.isArray(p.focusIds) && Array.isArray(p.order) &&
  (step === 'focus' ? p.focusIds.length > 0 : p.order.length > 0);
/** Every id the plan gives this step is a node of the page's data. Else the page would draw a blank or partial picture under relate_tab. */
const known = (p: ViewPlan, step: SizeStep, ix: GraphIndex): boolean => (step === 'focus' ? p.focusIds : p.order).every((id) => ix.nodes.has(id));

/** The plan's own ids for the step, before selectView includes the marked results (an answer's with their direct neighbours, the first view's chain alone). */
const pickedBy = (p: ViewPlan, step: SizeStep): Set<string> =>
  new Set(step === 'focus' ? p.focusIds : p.order.slice(0, STEP_TARGET[step]));

const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createGraphView(opts: ViewOptions = {}): GraphView {
  let el: HTMLElement | null = null;
  let renderer: Renderer | null = null;
  let mode: GraphView['mode'] = 'idle';
  let data: GraphData | null = null;
  let index: GraphIndex | null = null;
  let order: string[] = [];
  let step: SizeStep = opts.initialSize ?? 'focus';
  let focus: string | null = null;
  let scale = 1;
  let sync: Sync = EMPTY_SYNC;
  // OWNER-983: the sync that picked the picture's ids. A light-only sync (the report's hover or keyboard focus on a line) is `sync` for the marks
  // but never `picked`: it lights what is on screen and adds nothing, so the picture is the one the last picking sync made.
  let picked: Sync = EMPTY_SYNC;
  let lightNow = false;
  // FX0d: an answer has lit something since the data came. Until then the Focus view and the whole set (the 1k step) on the default company show their first-view marks.
  let touched = false;
  let firstMarks: { index: GraphIndex; first: ReturnType<typeof firstView> } | null = null;
  let shown = { nodes: 0, edges: 0 };
  let shownIds = new Set<string>();
  let shownResults = new Set<string>();
  let destroyed = false;
  let resolveReady: () => void = () => {};
  const ready: Promise<void> = new Promise((r) => (resolveReady = r));
  let pending: Promise<void> = Promise.resolve();
  // px of the stage's bottom a sheet covers; kept here so a renderer that loads after the call still hears it
  let cover = 0;
  // R3a (RELATE-DESIGN sec 3.2): Relate in the tab, when the page hands one in ready. `taken`: the plan the ids come from, for one focus and step.
  // `drawn`: what picked the ids on screen at the last draw, and with relate_tab the plan behind them (its ms is the picture's time; Orbit).
  // `asks`: draw requests made; a newer one makes an older one moot. `stopWait`: ends the wait in flight when a newer request makes it moot.
  let source: ViewSource | null = null;
  let taken: { plan: ViewPlan; focus: string; step: SizeStep } | null = null;
  let drawn: { by: 'page' | 'relate_tab'; focus: string | null; step: SizeStep; plan: ViewPlan | null } = { by: 'page', focus: null, step, plan: null };
  let asks = 0;
  let mismatches = 0;
  let stopWait: () => void = () => {};
  const waitFor = (stop: () => void) => { stopWait = stop; };

  const reduced = () => (opts.reducedMotion ?? prefersReducedMotion)();
  const events = (): GraphEvents & { reducedMotion: boolean } => ({
    reducedMotion: reduced(),
    onSelect: (id, how) => opts.onSelect?.(id, how),
    onSelectEdge: (id) => opts.onSelectEdge?.(id),
    onHover: (id) => opts.onHover?.(id),
    onNotice: (text) => opts.onNotice?.(text),
  });

  /** The node the picture centres on: the asked focus, else the default one. */
  const home = (): string | null => (!data || !index ? null : focus && index.nodes.has(focus) ? focus : defaultFocus(index, data));
  /** The plan for the focus and step asked now, or null: then the page picks. */
  const activePlan = (): ViewPlan | null => {
    const f = home();
    return taken && f !== null && taken.focus === f && taken.step === step ? taken.plan : null;
  };

  const counts = (): GraphCounts => {
    const f = home();
    // relate_tab only while the ids on screen are the plan of the focus and step asked now; a step still waiting for its plan is page
    const by = drawn.by === 'relate_tab' && drawn.focus === f && drawn.step === step ? 'relate_tab' : 'page';
    // the time is that of the plan behind the picture, and only with relate_tab: never a dropped, earlier or page plan's (Orbit)
    const live = by === 'relate_tab' ? drawn.plan : null;
    const picked = live ? pickedBy(live, step) : null;
    const extraResults = picked ? [...shownResults].filter((id) => shownIds.has(id) && !picked.has(id)).length : 0;
    const ringed = ringedNow();
    return {
      loaded: { nodes: data?.nodes.length ?? 0, edges: data?.edges.length ?? 0 },
      shown,
      step,
      focus: f,
      by,
      mismatches,
      ...(ringed ? { ringed } : {}),
      ...(live && picked ? {
        ms: live.ms, queries: live.queries, ...(live.reads ? { reads: live.reads } : {}),
        picked: picked.size, addedNeighbours: shown.nodes - picked.size - extraResults,
      } : {}),
    };
  };

  function markAll(marks: ReturnType<typeof computeState>, animate: boolean): void {
    renderer?.mark(marks, animate);
  }

  /** The ids a sync names: its highlighted nodes and glow, the ends of its highlighted edges, and its focus. */
  const resultIds = (sy: Sync): Set<string> => {
    const out = new Set<string>([...sy.highlight.nodes, ...sy.glow]);
    if (sy.focus) out.add(sy.focus);
    for (const id of sy.highlight.edges) {
      const e = index?.edges.get(id);
      if (e) { out.add(e.src); out.add(e.dst); }
    }
    return out;
  };
  const named = (sy: Sync): string[] => {
    const out = resultIds(sy);
    // A picked answer node means its immediate relationships belong in the same picture. In particular, the Focus walk follows ownership
    // links; include officer links too, and include every direct edge endpoint even when the 1k prefix stops before that neighbour.
    for (const id of [...out]) for (const e of index?.incident.get(id) ?? []) out.add(e.src === id ? e.dst : e.src);
    return [...out];
  };

  /**
   * The sync the marks show. While nothing has been asked, the Focus view and the whole set (the 1k step, where Explore opens) on the default
   * company show that company ringed and its owners chain lit (sizes.ts firstViewSync, FX0d, and Orbit's call on D-61), so the first picture
   * says which node is the company and which path is the chain. Once an answer has lit something it is the sync alone, as before: leaving an
   * answer goes dark. On another centre, or past 1k (10k, All), the sync alone.
   */
  const shownSync = (): Sync => {
    if (touched || (step !== 'focus' && step !== '1k') || !data || !index) return sync;
    const home = defaultFocus(index, data);
    if ((focus ?? home) !== home) return sync;
    if (firstMarks?.index !== index) firstMarks = { index, first: firstView(index, data) };
    return firstMarks.first?.sync ?? sync;
  };
  /**
   * What the run line adds on the whole set: who the ringed company is controlled by, since the picture names the ringed company alone. Only while
   * the first view's marks are on screen at 1k; never at Focus (it names its lit chain), after an answer, on another centre or past 1k.
   */
  const ringedNow = (): RingedChain | undefined => (step === '1k' && drawn.step === step && shownSync() !== sync ? firstMarks?.first?.ringed ?? undefined : undefined);
  /**
   * A first-view mark is drawn still, never moves the camera (only an answer's focus does, in apply) and lights its links with no band text. On
   * the whole set it also names the ringed company alone (askedNameOnly): its chain is a knot, and the run line says who it ends in.
   */
  const still = (s: Sync, marks: ReturnType<typeof computeState>) =>
    (s === sync ? marks : { ...undim(marks), focus: null, bands: false, ...(step === '1k' ? { askedNameOnly: true } : {}) });
  function showMarks(s: Sync, marks: ReturnType<typeof computeState>, animate: boolean): void {
    const hover = s === sync && lightNow;
    markAll(hover ? { ...still(s, marks), keepCamera: true } : still(s, marks), animate);
    opts.onAnswerMarks?.(s === sync && (s.highlight.nodes.length > 0 || s.highlight.edges.length > 0 || s.glow.length > 0));
    // OWNER-1018 P2-4: how many nodes the picture draws lit, for the stage's text alternative. A hover's light-only marks are not the answer's: they leave it.
    if (!hover) opts.onLit?.([...marks.nodes.values()].filter((v) => v.mark === 'lit' || v.glow !== null).length);
  }

  /**
   * What selectView adds to the plan's own ids. An answer's results come with their direct neighbours (named). A first-view mark adds the chain's own
   * ids and nothing around them: a top owner with many companies outside the plan would otherwise pull them all in and grow the 1k picture past 1k
   * (R3 N2), and past the live simulation's size.
   */
  const included = (): string[] => { const s = shownSync(); return s === sync ? named(picked) : [...resultIds(s)]; };
  const viewOf = (p: ViewPlan | null) =>
    p ? selectView(data!, index!, step, focus, p.order, included(), p.focusIds) : selectView(data!, index!, step, focus, order, included());
  const currentView = () => viewOf(activePlan());
  const isShown = (ids: string[]) => ids.length === shownIds.size && ids.every((id) => shownIds.has(id));

  /**
   * With a source: a draw request. Inside the one pending chain it asks the source for the plan of the focus and step asked now, waits at most
   * PLAN_WAIT_MS, takes the plan only if it fits that focus and step, then runs `then` (which draws). A newer request makes this one moot.
   */
  function ask(then: () => void): void {
    const mine = ++asks;
    stopWait();
    pending = pending.catch(() => {}).then(async () => {
      if (mine !== asks || destroyed) return;
      const src = source;
      const f = home();
      const s = step;
      const p = src && f !== null ? await planWithin(src, f, s, PLAN_WAIT_MS, waitFor) : null;
      if (mine !== asks || destroyed) return;
      const ok = src !== null && src === source && f !== null && f === home() && s === step && fits(p, f, s);
      const whole = ok && known(p, s, index!);
      if (ok && !whole) mismatches++;
      taken = whole ? { plan: p, focus: f, step: s } : null;
      then();
    });
  }

  /**
   * With a source set after the first paint (Relate got ready): ask for the plan of the view on screen, at most PLAN_WAIT_MS. The same ids
   * change nothing on screen, only `by`; other ids keep the page picture and add one to the local mismatch count. Never draws.
   */
  function verify(): void {
    const mine = asks;
    pending = pending.catch(() => {}).then(async () => {
      const src = source;
      const f = home();
      const s = step;
      if (mine !== asks || destroyed || !src || f === null || !renderer || !data || !index) return;
      const p = await planWithin(src, f, s, VERIFY_WAIT_MS, waitFor);
      if (mine !== asks || destroyed || src !== source || f !== home() || s !== step || !fits(p, f, s)) return;
      if (known(p, s, index) && isShown(viewOf(p).ids)) {
        taken = { plan: p, focus: f, step: s };
        drawn = { by: 'relate_tab', focus: f, step: s, plan: p };
        opts.onCounts?.(counts());
      } else mismatches++;
    });
  }

  /** `redrawMarks` false: the caller marks next (a new question), so the plain mark is skipped. `quiet`: the redraw is an answer's. */
  function draw(redrawMarks = true, quiet = false): void {
    if (!renderer || !data || !index) return;
    const plan = activePlan();
    const s = shownSync();
    const view = viewOf(plan);
    drawn = { by: plan ? 'relate_tab' : 'page', focus: home(), step, plan };
    const degrees = new Map(view.ids.map((id) => [id, index!.incident.get(id)?.length ?? 0] as const));
    shown = { nodes: view.nodes.length, edges: view.edges.length };
    shownIds = new Set(view.ids);
    shownResults = resultIds(s);
    const model: RenderModel = { nodes: view.nodes, edges: view.edges, layout: data.layout, layoutScale: scale, degrees, kinds: nodeKinds(data), step, focus: focus ?? defaultFocus(index, data), animate: !reduced(), ...(quiet ? { quiet: true } : {}) };
    const first = renderer.show(model);
    // a redraw (a new size step) must not re-zoom to the sync's focus node: only apply() moves the camera there
    if (redrawMarks) showMarks(s, { ...computeState(view, s), focus: null }, false);
    opts.onCounts?.(counts());
    void Promise.resolve(first).then(resolveReady);
  }

  function drawData(): void {
    if (!renderer || !data) return;
    if (source) ask(() => draw());
    else draw();
  }

  function finishApply(next: Sync, focusChanged: boolean, ringedBefore?: RingedChain, light = false): void {
    if (!renderer || !data || !index) return;
    // an answer can name nodes the step on screen does not reach (1k, 10k): they are added, so none is missing. A light-only sync never redraws:
    // what it names that the picture does not hold is not lit (OWNER-983: a hover adds 0 nodes, so nothing is fitted or brought into view either)
    const view = currentView();
    const redraw = !light && (focusChanged || !isShown(view.ids));
    const s = shownSync();
    // an answer's added nodes settle off screen (moving every one of them frame by frame is what made a highlight slow); a new focus
    // is a new picture, so it springs into room like a size step
    if (redraw) draw(false, !focusChanged);
    else if (!light) {
      // nothing redrawn: the ids on screen are the view's, so what picked them is what picked the view
      const plan = activePlan();
      const now = { by: plan ? 'relate_tab' as const : 'page' as const, focus: home(), step, plan };
      const before = counts().addedNeighbours;
      const changed = now.by !== drawn.by || now.focus !== drawn.focus || now.step !== drawn.step || now.plan !== drawn.plan;
      drawn = now;
      shownResults = resultIds(s);
      const current = counts();
      if (changed || current.addedNeighbours !== before || current.ringed !== ringedBefore) opts.onCounts?.(current);
    }
    // then the chain lights in order (animated unless the user asked for reduced motion), in every step; a first-view mark is drawn still
    showMarks(s, computeState(redraw ? currentView() : view, s), s === next && !reduced());
  }

  const self: GraphView = {
    get mode() { return mode; },
    get ready() { return ready; },
    mount(target) {
      el = target;
      const probe = opts.probe ?? (() => hasWebGL2(target.ownerDocument));
      if (!probe()) {
        mode = 'list';
        renderer = new ListRenderer(target, { onSelect: (id, how) => opts.onSelect?.(id, how) });
        drawData();
        return;
      }
      mode = 'webgl';
      // the label face is loaded first: sigma cuts its glyph atlas on a canvas, which does not wait for a web font
      const load = opts.loadRenderer ?? (async () => { await ensureLabelFont(); return (await import('./sigmaRenderer')).createSigmaRenderer; });
      pending = load().then(
        (factory) => {
          if (destroyed || !el) return;
          renderer = factory(el, events());
          if (cover > 0) renderer.setCover?.(cover);
          drawData();
        },
        () => {
          // the renderer would not load (a lost context, a blocked chunk): fall back to the list rather than a blank page
          if (destroyed || !el) return;
          mode = 'list';
          renderer = new ListRenderer(el, { onSelect: (id, how) => opts.onSelect?.(id, how) });
          drawData();
        },
      );
    },
    setData(next) {
      const first = data === null;
      data = next;
      index = indexGraph(next);
      if (first && sync.focus && index.nodes.has(sync.focus)) focus = sync.focus;
      scale = layoutScale(next);
      const f = focus && index.nodes.has(focus) ? focus : defaultFocus(index, next);
      order = clusterOrder(index, next, f);
      // A new world needs its own plan before drawing.
      taken = null;
      drawn = { ...drawn, by: 'page', plan: null };
      asks++;
      stopWait();
      drawData();
    },
    apply(next) {
      const ringedBefore = ringedNow();
      // a light-only sync (Sync.lightOnly) only lights what is on screen. It needs a picture an earlier sync picked, and no new focus: else it is a full apply
      const light = next.lightOnly === true && touched && !(next.focus && index?.nodes.has(next.focus) && next.focus !== focus);
      sync = next;
      lightNow = light;
      if (!light) picked = next;
      if (named(next).length > 0) touched = true;
      let focusChanged = false;
      if (next.focus && index?.nodes.has(next.focus) && next.focus !== focus && data) {
        // a new focus node in the sync leads the Focus view; the order is rebuilt so every step still holds the one below
        focus = next.focus;
        order = clusterOrder(index, data, focus);
        focusChanged = true;
      }
      // with a source, a new focus waits (at most PLAN_WAIT_MS) for its plan, then draws and marks
      if (focusChanged && source) ask(() => finishApply(next, true));
      else finishApply(next, focusChanged, ringedBefore, light);
    },
    zoomTo(id) { renderer?.zoomTo(id); },
    screenPos(id) { return renderer?.screenPos(id) ?? null; },
    setSize(next, f) {
      step = next;
      if (f !== undefined && f !== null && index?.nodes.has(f) && f !== focus && data) {
        focus = f;
        order = clusterOrder(index, data, focus);
      }
      if (source) ask(() => draw());
      else draw();
    },
    getSize() { return step; },
    counts,
    zoomBy(factor) { renderer?.zoomBy(factor); },
    fit() { renderer?.fit(); },
    cameraHold() {
      const f = home();
      const cam = renderer?.camera?.();
      const at = f !== null && cam ? renderer?.screenPos(f) : null;
      return f !== null && cam && at ? { focus: f, ratio: cam.ratio, x: at.x, y: at.y } : null;
    },
    holdCamera(hold) { renderer?.holdCamera?.(hold); },
    setResizing(on) { renderer?.setResizing?.(on); },
    setSource(src) {
      if (src === source) return;
      source = src;
      // a new source, or none: no plan of the old one holds. The picture stays when its ids are the page's; else the page redraws it.
      // (A wait on the old source runs out as before: ask and verify recheck the source after it, plants R5 and R9.)
      taken = null;
      if (drawn.by === 'relate_tab') {
        drawn = { ...drawn, by: 'page', plan: null };
        if (renderer && data && index) {
          if (isShown(currentView().ids)) opts.onCounts?.(counts());
          else draw();
        }
      }
      if (src) verify();
    },
    setCover(px) {
      cover = Number.isFinite(px) ? Math.max(0, px) : 0;
      renderer?.setCover?.(cover);
    },
    destroy() {
      destroyed = true;
      // R3b (R3a re-check NIT-2): a view that is gone picked nothing: counts() never says relate_tab, or carries a time, after destroy
      taken = null;
      drawn = { by: 'page', focus: null, step, plan: null };
      renderer?.destroy();
      renderer = null;
      el = null;
      mode = 'idle';
      void pending;
    },
  };
  return self;
}
