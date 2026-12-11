// Slice C1 of Insights v2: the read-only mini graph of the selected company (INSIGHTS-V2-BUILD-DESIGN sec 4.1). It owns one graph view (initialSize all, mounted once, one WebGL
// context); a new selection sets new data on the same view. The company is the asked ring, a loop it sits on is the highlighted path, nothing else is marked and nothing glows.
// Lane B mounts it through the S0 props (`graph`, `onOpenInExplore`) and the required `selected`.
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import uiText from '../../../../contracts/ui_text.json';
import type { NodeChip, Refs, Sync } from '../../contracts/ui';
import { CONTROLS_AIR, TOP_PAD } from '../../graph/camera';
import { kindNames } from '../../graph/kindName';
import { nodeKinds } from '../../graph/kinds';
import { ensureLabelFont } from '../../graph/labelFont';
import { indexGraph } from '../../graph/logic';
import { NodeCard, nextPinned } from '../../graph/NodeCard';
import type { GraphView, Renderer, RendererFactory } from '../../graph/types';
import { createGraphView } from '../../graph/view';
import type { CompanyGraph as CompanyGraphData } from '../../insights/companyGraph';
import type { Read } from '../../insights/model';
import { runLine } from '../../insights/run';
import '../../graph/graph.css';
import './companyGraph.css';

/** The pane's graph: the shaped neighbourhood of the selected company and how its two reads went (null before a company is selected). */
export interface CompanyGraphProps {
  graph: Read<CompanyGraphData> | null;
  /** The company the pane has selected now (null: none). An answer for another company is a late one: it is not drawn. Required, so a mount cannot switch the guard off. */
  selected: string | null;
  /** The company's name from the pane header, for the accessible name of the picture. */
  name?: string;
  /** The loop the selected company sits on, as the node and link ids of its path (from the same selection; lane A reads it from the loops read); null when it sits on none. */
  loop?: Refs | null;
  onOpenInExplore?: (companyId: string) => void;
}

const W = uiText.insights;
const NO_LOOP: Refs = { nodes: [], edges: [] };
/** The words of one link in the text twin: the list view's own verbs (graph/fallback.ts; "controls" is never said of a link). */
const VERB = { CONTROLS: 'has significant control of', OFFICER_OF: 'is an officer of' } as const;
const ZOOM_STEP = 1.6;

/**
 * How far the stage reaches above its visible box. The renderer's fit keeps TOP_PAD px free at the top of the stage for chips that float over the Explore
 * graph and CONTROLS_AIR px at the bottom; nothing floats over this picture, and 70 free px of a 256 px box is what left it small. With the stage reaching
 * TOP_PAD - 2 * CONTROLS_AIR above the box (the box clips it), the picture keeps CONTROLS_AIR px of air at the bottom and twice that at the top, where the name of
 * the highest node can sit above its disc.
 */
export const STAGE_LIFT = TOP_PAD - 2 * CONTROLS_AIR;

/**
 * The renderer names only the asked company when the picture is first fitted and every other node once the visitor has zoomed in (owner ruling A, made for the
 * Explore graph). The mini graph is small: its company and its neighbours are named at the fit, the renderer placing each name clear of the others and cutting
 * it with an ellipsis where it must. The renderer's own answer for when names come on is replaced by "always, once the first fit has been made".
 */
export function namedAtFit<R extends Renderer>(r: R): R {
  const own = r as R & { namesRatio?: () => number | null };
  if (typeof own.namesRatio !== 'function') return r;
  const asked = own.namesRatio.bind(own);
  own.namesRatio = () => (asked() === null ? null : Number.POSITIVE_INFINITY);
  return r;
}

/** The view's renderer loader: the usual one (label face first, then the sigma chunk), with the names on at the fit and a drag that moves only the dragged node (D-83). */
export async function loadNamedRenderer(): Promise<RendererFactory> {
  await ensureLabelFont();
  const { createSigmaRenderer } = await import('../../graph/sigmaRenderer');
  return (el, events) => namedAtFit(createSigmaRenderer(el, { ...events, dragAlone: true, loopCaptions: true }));
}

/** The word for a read that has nothing to draw, or null when there is a picture. */
export function stateWord(graph: Read<CompanyGraphData>, drawable: boolean): string | null {
  if (drawable) return null;
  if (graph.status === 'waiting') return W.states.waiting;
  if (graph.status === 'empty') return W.states.empty;
  if (graph.status === 'error') return graph.error === 'too_large' ? W.states.too_large : graph.error === 'read_only' ? W.states.read_only : W.states.failed;
  // ok with no node: nothing to draw. Else the answer is not for the company selected now, or the read has not run: nothing to show for this company yet.
  return graph.status === 'ok' && graph.data !== null && graph.data.data.nodes.length === 0 ? W.states.empty : W.states.not_run;
}

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

/** The footer: the run line of the two reads (a live read with a time only). The brand credit is not repeated here (owner #667, CREDIT-ONCE item 3). */
function RunRow({ graph }: { graph: Read<CompanyGraphData> }): ComponentChildren {
  const ran = graph.status === 'ok' ? runLine(graph) : null;
  return ran ? (
    <p class="cg-foot" data-testid="company-graph-foot">
      <span class="cg-run" data-testid="company-graph-run">{ran}</span>
    </p>
  ) : null;
}

function Pane({ graph, selected, name, loop, onOpenInExplore }: CompanyGraphProps & { graph: Read<CompanyGraphData> }): ComponentChildren {
  const stage = useRef<HTMLDivElement>(null);
  const view = useRef<GraphView | null>(null);
  const [mode, setMode] = useState<GraphView['mode']>('idle');
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);

  // What may be drawn: an ok answer with nodes, for the company selected now (a late answer for an older selection is dropped).
  const shaped = graph.status === 'ok' ? graph.data : null;
  const drawn = shaped !== null && shaped.data.nodes.length > 0 && shaped.focus === selected ? shaped : null;
  const data = drawn?.data ?? null;
  const focus = drawn?.focus ?? null;
  const mark = loop ?? NO_LOOP;
  const markKey = `${mark.nodes.join(',')}|${mark.edges.join(',')}`;

  // one view for the life of the pane
  useEffect(() => {
    const v = createGraphView({
      initialSize: 'all',
      loadRenderer: loadNamedRenderer,
      // drawn at rest: with motion, the renderer fits the seed layout and the asked ring below ends its refit once the layout has settled, so the fit would be of a picture
      // that then grows out of it. At rest the layout is settled off screen first and fitted once (the pane changes with every selection: it should not wander either).
      reducedMotion: () => true,
      onSelect: (id) => setPinned((p) => (id === null ? null : nextPinned(p, { type: 'select', id }))),
      onHover: setHovered,
    });
    view.current = v;
    v.mount(stage.current!);
    setMode(v.mode);
    // a renderer that would not load falls back to the list after the mount: read the mode again once the first picture is there
    void v.ready.then(() => { if (view.current === v) setMode(v.mode); });
    return () => {
      v.destroy();
      view.current = null;
    };
  }, []);

  // a new selection: new data on the same view, and the cards of the old one closed
  useEffect(() => {
    setPinned(null);
    setHovered(null);
    if (data) view.current?.setData(data);
  }, [data]);

  // the company is the asked ring; the loop it sits on is the lit path; nothing glows (glow is a data state, never decoration). Then the whole
  // picture is fitted again (owner #888 G5): the new data was fitted before its marks named the company and its loop, and the mark only brings
  // those named nodes into view, so a name that ran past the edge moved the camera onto the company or its loop and left the rest of the group out.
  useEffect(() => {
    if (!data || !focus) return;
    const sync: Sync = { highlight: { nodes: [...mark.nodes], edges: [...mark.edges] }, glow: [], focus };
    view.current?.apply(sync);
    view.current?.fit();
  }, [data, focus, markKey]);

  const index = useMemo(() => (data ? indexGraph(data) : null), [data]);
  const kinds = useMemo(() => (data ? nodeKinds(data) : null), [data]);
  const names = useMemo(() => (data ? kindNames(data) : null), [data]);
  const node = (id: string | null): NodeChip | null => (id && index ? index.nodes.get(id) ?? null : null);
  const pinnedNode = node(pinned);
  const hoverNode = hovered !== pinned ? node(hovered) : null;
  const anchorOf = (id: string) => () => view.current?.screenPos(id) ?? null;
  const word = stateWord(graph, drawn !== null);
  const webgl = mode === 'webgl';
  const label = name ? `${W.pane.graph}: ${name}` : W.pane.graph;

  return (
    <div class="cg" data-testid="company-graph" onKeyDown={(e) => { if (e.key === 'Escape' && pinned) { setPinned(null); e.stopPropagation(); } }}>
      <div class="cg-stage-box">
        <div
          class="cg-stage graph-stage"
          ref={stage}
          data-testid="company-graph-stage"
          style={webgl ? { top: `-${STAGE_LIFT}px` } : undefined}
          role={webgl ? 'img' : undefined}
          aria-label={webgl ? label : undefined}
          {...(drawn ? {} : { 'data-hidden': '' })}
        />
        {word ? <p class="cg-state" data-testid="company-graph-state" role="status">{word}</p> : null}
        {drawn && hoverNode ? <NodeCard key={`h:${hoverNode.id}`} node={hoverNode} kind={kinds?.get(hoverNode.id)} name={names?.get(hoverNode.id)} variant="hover" anchorOf={anchorOf(hoverNode.id)} /> : null}
        {drawn && pinnedNode ? (
          <NodeCard
            key={`p:${pinnedNode.id}`}
            node={pinnedNode}
            kind={kinds?.get(pinnedNode.id)}
            name={names?.get(pinnedNode.id)}
            variant="pinned"
            controllers={pinnedNode.label === 'Company' ? (index?.inControls.get(pinnedNode.id)?.length ?? 0) : null}
            anchorOf={anchorOf(pinnedNode.id)}
            onClose={() => setPinned(null)}
          />
        ) : null}
      </div>
      {drawn && webgl ? (
        <ul class="gc-visually-hidden" data-testid="company-graph-twin" aria-label={W.pane.list}>
          {drawn.data.edges.map((e) => (
            <li key={e.id}>{node(e.src)?.text ?? e.src} {VERB[e.type]} {node(e.dst)?.text ?? e.dst}{e.text ? `, ${e.text}` : ''}</li>
          ))}
        </ul>
      ) : null}
      {drawn && (webgl || drawn.more) ? (
        <div class="cg-bar">
          {webgl ? (
            <div class="cg-zoom" role="group" aria-label="Zoom">
              <button type="button" class="gc-btn" aria-label="Zoom in" onClick={() => view.current?.zoomBy(ZOOM_STEP)}><Icon d="M12 5v14M5 12h14" /></button>
              <button type="button" class="gc-btn" aria-label="Zoom out" onClick={() => view.current?.zoomBy(1 / ZOOM_STEP)}><Icon d="M5 12h14" /></button>
              <button type="button" class="gc-btn" aria-label="Fit the graph to the view" onClick={() => view.current?.fit()}><Icon d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></button>
            </div>
          ) : null}
          {drawn.more ? <p class="cg-more" data-testid="company-graph-more">{W.pane.more}</p> : null}
        </div>
      ) : null}
      {drawn && onOpenInExplore ? <button type="button" class="cg-open" onClick={() => onOpenInExplore(drawn.focus)}>{W.pane.open}</button> : null}
      <RunRow graph={graph} />
    </div>
  );
}

export function CompanyGraph(props: CompanyGraphProps): ComponentChildren {
  return props.graph ? <Pane {...props} graph={props.graph} /> : null;
}
