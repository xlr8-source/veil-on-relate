import { Component, type ComponentChildren, type VNode } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { UiPayload } from '../contracts/ui';
import type { ActionHub } from './actions';
import type { BoundView } from '../agent/viewParts';
import { AnswerView } from './answer';
import { BandChartView } from './bandChart';
import { ChainCardView } from './chainCard';
import { ComposedView } from './composed';
import { buildLookup, GenUiContext, type RelateTime } from './context';
import { CypherBlockView } from './cypherBlock';
import { MiniGraphView } from './miniGraph';
import { useReducedMotion } from './motion';
import { NoticeView, PlaceholderNotice } from './notice';
import { isDrawable } from './shape';
import { TableView } from './table';
import './genui.css';

/** A part that throws while drawing is replaced by a calm notice. The other parts stay. */
class Boundary extends Component<{ fallback: VNode; children?: ComponentChildren }, { failed: boolean }> {
  override state = { failed: false };
  static override getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const VIEWS: Record<string, (p: { c: any; index: number }) => VNode> = {
  chain_card: ChainCardView,
  band_chart: BandChartView,
  table: TableView,
  mini_graph: MiniGraphView,
  cypher_block: CypherBlockView,
  answer: AnswerView,
  notice: NoticeView,
};

/** Draws one component of a payload. An unknown kind, or a part that cannot be drawn, becomes a notice and never throws. */
export function ComponentView({ component, index }: { component: unknown; index: number }) {
  const c = typeof component === 'object' && component !== null ? (component as Record<string, unknown>) : null;
  const id = c && typeof c['key'] === 'string' ? c['key'] : `c${index}`;
  const kind = c && typeof c['kind'] === 'string' ? c['kind'] : null;
  const View = kind ? VIEWS[kind] : undefined;
  if (!c || !View) return <PlaceholderNotice id={id} index={index} unknown={kind ?? 'none'} />;
  // checked first: the server renderer has no error boundary, so a part with missing fields must not reach its view
  if (!isDrawable(kind!, c)) return <PlaceholderNotice id={id} index={index} broken={kind!} />;
  return (
    <Boundary fallback={<PlaceholderNotice id={id} index={index} broken={kind!} />}>
      <View c={c} index={index} />
    </Boundary>
  );
}

export interface GenUiPayloadProps {
  payload: UiPayload;
  /** One hub per graph, shared by every answer on screen: the standing highlight belongs to the graph, not to an answer. */
  hub: ActionHub;
  /**
   * Make this payload the standing state of the graph: its own sync (highlight, glow, focus) goes to the hub and the graph
   * when it arrives. Pass true for the newest answer only (`applySync={isLatest}`). An older answer passes false and never
   * touches the graph's standing state, so leaving one of its rows cannot bring back its own old highlight. On by default.
   */
  applySync?: boolean;
  /** How long the query ran in Relate. The Cypher block says so ("ran in Relate, N ms"); `label` replaces the standard wording. */
  relate?: RelateTime | null;
  /** Ignored since the Cypher is always shown (owner E8). Still accepted, so a caller written before that keeps compiling. */
  cypherOpen?: boolean;
  /**
   * The payload is a replay (a With AI worked example, the Landing's diagram). Every replay in this repo is a hand-written worked example made on
   * an earlier small example set, not on the data the page draws (FX0d; recordedCopy.test.tsx pins the stores), so its cards say that and claim
   * no filing. Default false.
   */
  recorded?: boolean;
  /**
   * The composed view of a live answer. When given it is drawn first and in place of the answer card and the result cards; the Cypher block (the
   * proof of what ran) stays, and the payload's sync still lights the graph.
   */
  view?: BoundView | null;
  /** Ask a question as if the visitor had typed it (the next-question chips of a card). Absent: the chips are drawn as a plain list. */
  onAsk?: (question: string) => void;
}

/** All the components of one answer, in order, wired to the graph through the hub. */
export function GenUiPayload({ payload, hub, applySync = true, relate = null, recorded = false, view = null, onAsk }: GenUiPayloadProps) {
  const reduced = useReducedMotion();
  const lookup = useMemo(() => buildLookup(payload), [payload]);
  // a recording's data is the earlier example set whatever door serves the page: it never claims the real source
  // the page hands over a fresh onAsk on every render; the context gets one stable function that calls the latest, so a render of the page does not re-render every card
  const askRef = useRef(onAsk);
  askRef.current = onAsk;
  const ask = useMemo(() => (onAsk ? (q: string) => askRef.current?.(q) : null), [onAsk !== undefined]);
  const value = useMemo(() => ({ hub, tools: Array.isArray(payload.source?.tools) ? payload.source.tools : [], lookup, relate, recorded, onAsk: ask }), [hub, payload, lookup, relate, recorded, ask]);
  useEffect(() => {
    if (applySync && payload.sync) hub.setStanding(payload.sync, true);
  }, [payload, hub, applySync]);
  const all: unknown[] = Array.isArray(payload.components) ? payload.components : [];
  const components = view ? all.filter((c) => typeof c === 'object' && c !== null && (c as { kind?: unknown }).kind === 'cypher_block') : all;
  return (
    <GenUiContext.Provider value={value}>
      <div class="gu-stack" data-genui="payload" data-motion={reduced ? 'reduced' : 'full'}>
        {view ? <ComposedView view={view} /> : null}
        {components.map((c, i) => <ComponentView key={i} component={c} index={i} />)}
      </div>
    </GenUiContext.Provider>
  );
}
