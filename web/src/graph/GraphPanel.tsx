// The graph with its controls, as one component the Explore page drops in. It owns one GraphView.
import type { Ref } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import uiText from '../../../contracts/ui_text.json';
import type { GraphData } from '../backend/types';
import type { NodeChip, Sync } from '../contracts/ui';
import { GraphControls } from './GraphControls';
import { kindNames, type KindName } from './kindName';
import { nodeKinds, type NodeKind } from './kinds';
import { indexGraph } from './logic';
import { listRowOf } from './fallback';
import { NodeCard, nextPinned, useCardRead } from './NodeCard';
import { usePhoneQuery } from './phone';
import { G } from './strings';
import type { GraphCounts, GraphRelate, GraphView } from './types';
import { useViewCase } from '../savecase/useViewCase';
import type { SizeStep } from './sizes';
import { createGraphView } from './view';
import './graph.css';

/** The text alternative of the canvas: how much of the graph is on screen and how many nodes the picture draws lit (OWNER-1018 P2-4: the view's own count). */
export function stageSummary(counts: GraphCounts, lit: number): string {
  return G.stageSummary(counts.shown.nodes, counts.loaded.nodes, lit);
}

const emptyCounts = (step: SizeStep): GraphCounts => ({ loaded: { nodes: 0, edges: 0 }, shown: { nodes: 0, edges: 0 }, step });

export interface GraphPanelProps {
  data: GraphData | null;
  sync?: Sync;
  onSelect?(id: string | null): void;
  /** Receives the view once, so the page can call zoomTo and screenPos. */
  onView?(view: GraphView): void;
  /**
   * R3b: Relate in this tab (pages/explore/useGraphSource.ts): the source goes to the view (setSource), and the starter goes to the Start button
   * (declined phase only). The graph prints no caption about either (OWNER-963). Absent: no source and no button.
   */
  relate?: GraphRelate;
  /** The size step the picture opens on (the size control reads it before any data comes). Absent: Focus. Explore opens on '1k', the whole set (D-61). */
  initialSize?: SizeStep;
  /** BACK-951: every change of the pinned card, and a card to pin (or none) the page asks for, once per new object (Back in the Trace pane). */
  onPin?(id: string | null): void;
  pin?: { id: string | null } | null;
}

/**
 * The calm line shown over the stage when the picture could not be kept up: the text only, announced politely. The region is always
 * mounted and only its text changes (some screen readers miss text that arrives with a new region); with no text it is empty and hidden.
 */
export const GraphNotice = ({ text }: { text: string }) => (
  <p class="graph-notice" role="status" data-testid="graph-notice">{text}</p>
);

export function GraphPanel({ data, sync, onSelect, onView, relate, initialSize = 'focus', onPin, pin }: GraphPanelProps) {
  const stage = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const view = useRef<GraphView | null>(null);
  const [counts, setCounts] = useState<GraphCounts>(() => emptyCounts(initialSize));
  const [notice, setNotice] = useState<string | null>(null);
  const [, setReady] = useState(0);
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [answerOnScreen, setAnswerOnScreen] = useState(false);
  const [lit, setLit] = useState(0);
  const [fromKeyboard, setFromKeyboard] = useState(false);
  const phone = usePhoneQuery();
  // the page may pass a new callback on every render: the view always calls the latest one
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const index = useMemo(() => (data ? indexGraph(data) : null), [data]);
  const kinds = useMemo(() => (data ? nodeKinds(data) : null), [data]);
  const names = useMemo(() => (data ? kindNames(data) : null), [data]);

  useEffect(() => {
    const v = createGraphView({
      initialSize,
      onSelect: (id, how) => {
        // a node click pins its card (a second click on it unpins); the empty graph unpins. The page hears every click as before.
        setPinned((p) => (id === null ? nextPinned(p, { type: 'empty' }) : nextPinned(p, { type: 'select', id })));
        setFromKeyboard(how === 'keyboard');
        onSelectRef.current?.(id);
      },
      onSelectEdge: () => setPinned(null),
      onHover: setHovered,
      onCounts: setCounts,
      onAnswerMarks: setAnswerOnScreen,
      onLit: setLit,
      onNotice: setNotice,
    });
    view.current = v;
    v.mount(stage.current!);
    onView?.(v);
    setReady((n) => n + 1);
    return () => {
      v.destroy();
      view.current = null;
    };
  }, []);

  // R3b: Relate picks the ids while it is ready; null hands the picking back to the page (the view drops any plan of the old source)
  const source = relate?.source ?? null;
  useEffect(() => {
    view.current?.setSource(source);
  }, [source]);

  useEffect(() => {
    if (data && view.current) view.current.setData(data);
  }, [data]);

  useEffect(() => {
    if (sync && view.current) view.current.apply(sync);
  }, [sync]);

  // The canvas can leave focus on the body. Listen for Escape there while the pinned card is open.
  useEffect(() => {
    if (!pinned) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const t = e.target as Node | null;
      const nowhere = t === document.body || t === document.documentElement || t === document;
      if (nowhere || (t && panel.current?.contains(t))) setPinned(nextPinned(pinned, { type: 'escape' }));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pinned]);

  // a card opened from a list row and then closed (Escape or Close): the focus goes back to that row instead of being lost
  const lastPinned = useRef<{ id: string; keyboard: boolean } | null>(null);
  useEffect(() => {
    const before = lastPinned.current;
    lastPinned.current = pinned ? { id: pinned, keyboard: fromKeyboard } : null;
    if (pinned || !before || !before.keyboard || !panel.current) return;
    const active = document.activeElement;
    if (active && active !== document.body && !panel.current.contains(active)) return;
    listRowOf(panel.current, before.id)?.focus();
  }, [pinned]);

  useEffect(() => { onPin?.(pinned); }, [pinned]);
  useEffect(() => { if (pin) setPinned(pin.id); }, [pin]);

  const node = (id: string | null) => (id && index ? index.nodes.get(id) ?? null : null);
  const pinnedNode = node(pinned);
  // Save case (savecase/): the size step and the pinned company card are published for the button, and a saved case's view part is taken here
  useViewCase(view, index, counts.step, pinnedNode, setPinned);
  const hoverNode = hovered !== pinned ? node(hovered) : null;
  const anchorOf = (id: string) => () => view.current?.screenPos(id) ?? null;
  const read = useCardRead(source, pinnedNode?.id ?? null);

  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return (
    <GraphPanelView
      stageRef={stage}
      panelRef={panel}
      view={view.current}
      counts={counts}
      reduced={reduced}
      {...(relate ? { onStart: relate.onStart } : {})}
      notice={notice ?? (!data && relate?.phase === 'starting' ? uiText.tab_runtime.starting : '')}
      summary={view.current?.mode === 'webgl' ? stageSummary(counts, lit) : undefined}
      hoverNode={hoverNode}
      pinnedNode={pinnedNode}
      answerOnScreen={answerOnScreen}
      kinds={kinds}
      names={names}
      controllers={pinnedNode?.label === 'Company' ? (read?.controllers ?? index?.inControls.get(pinnedNode.id)?.length ?? 0) : null}
      cardRelate={read}
      fromKeyboard={fromKeyboard}
      docked={phone}
      anchorOf={anchorOf}
      onClose={() => setPinned(nextPinned(pinned, { type: 'close' }))}
      onKeyDown={(e) => {
        // Escape closes the card first and is then used up; with no card open it goes on to the page (which leaves the answer)
        if (e.key === 'Escape' && pinned) { setPinned(nextPinned(pinned, { type: 'escape' })); e.stopPropagation(); }
      }}
    />
  );
}

export interface GraphPanelViewProps {
  stageRef: Ref<HTMLDivElement> | undefined;
  panelRef: Ref<HTMLDivElement> | undefined;
  view: GraphView | null;
  counts: GraphCounts;
  reduced: boolean;
  /** The Start button's starter (GraphControls), only in the declined phase. Absent or null: no button. */
  onStart?: (() => void) | null;
  notice: string;
  /** The text alternative of the canvas (WebGL only); undefined for the list. */
  summary: string | undefined;
  hoverNode: NodeChip | null;
  pinnedNode: NodeChip | null;
  answerOnScreen?: boolean;
  /** The kind of each node (kinds.ts), from the links of the whole data: the cards say it in words. */
  kinds?: ReadonlyMap<string, NodeKind> | null;
  /** The kind of each node in words (kindName.ts), from the same links: the one name every surface uses. */
  names?: ReadonlyMap<string, KindName> | null;
  controllers: number | null;
  /** R1 S7: Relate's read of the pinned company (GraphPanel useCardRead); null or absent: no line. */
  cardRelate?: { ms: number } | null;
  fromKeyboard: boolean;
  /** A phone: the pinned card is docked in the flow under the stage. DOM order stays stage, (list host), card, controls. */
  docked: boolean;
  anchorOf(id: string): () => { x: number; y: number } | null;
  onClose(): void;
  onKeyDown(e: KeyboardEvent): void;
}

/** What GraphPanel draws, with every piece of state passed in: the state lives in GraphPanel, the markup here (so a test can render a pinned card). */
export function GraphPanelView(p: GraphPanelViewProps) {
  return (
    <div class="graph-panel" data-testid="graph-panel" ref={p.panelRef} onKeyDown={p.onKeyDown}>
      <div class="graph-stage" ref={p.stageRef} data-testid="graph-stage" role={p.summary !== undefined ? 'img' : undefined} aria-label={p.summary} />
      <GraphNotice text={p.notice} />
      {p.hoverNode ? <NodeCard key={`h:${p.hoverNode.id}`} node={p.hoverNode} kind={p.kinds?.get(p.hoverNode.id)} name={p.names?.get(p.hoverNode.id)} variant="hover" anchorOf={p.anchorOf(p.hoverNode.id)} /> : null}
      {p.pinnedNode ? (
        <NodeCard
          key={`p:${p.pinnedNode.id}`}
          node={p.pinnedNode}
          kind={p.kinds?.get(p.pinnedNode.id)}
          name={p.names?.get(p.pinnedNode.id)}
          variant="pinned"
          controllers={p.controllers}
          relate={p.cardRelate ?? null}
          anchorOf={p.anchorOf(p.pinnedNode.id)}
          focusOnOpen={p.fromKeyboard}
          docked={p.docked}
          onClose={p.onClose}
        />
      ) : null}
      {p.view ? <GraphControls view={p.view} counts={p.counts} reduced={p.reduced} answerOnScreen={p.answerOnScreen ?? false} onStart={p.onStart ?? null} /> : null}
    </div>
  );
}
