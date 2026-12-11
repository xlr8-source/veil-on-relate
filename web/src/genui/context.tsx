import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { EdgeChip, EdgeId, NodeChip, NodeId, Sync, UiPayload } from '../contracts/ui';
import { createActionHub, type ActionHub } from './actions';

/** Names for ids, collected from everything in the payload, so a source line can say "Jane D." beside "p:P501". */
export interface Lookup { nodes: Map<NodeId, NodeChip>; edges: Map<EdgeId, EdgeChip> }

/** The time a query took in Relate. `label`, when given, is the whole line (already plain English) and replaces the standard one. */
export interface RelateTime { ms: number; label?: string }

export interface GenUiContextValue {
  hub: ActionHub;
  /** The tools this turn's data came from. Empty means no source is recorded. */
  tools: string[];
  lookup: Lookup;
  /** The "ran in Relate, N ms" line for the Cypher block, or null for none. */
  relate: RelateTime | null;
  /** The cards play a replay, a worked example made on an earlier small example set (FX0d): their words name that set, never the page's data. */
  recorded: boolean;
  /** Ask a question as if the visitor had typed it (a card's next-question chips). Null: the chips are a plain list. */
  onAsk: ((question: string) => void) | null;
}

export const EMPTY_SYNC: Sync = { highlight: { nodes: [], edges: [] }, glow: [], focus: null };

export const GenUiContext = createContext<GenUiContextValue>({
  hub: createActionHub({ graph: null, base: EMPTY_SYNC }),
  tools: [],
  lookup: { nodes: new Map(), edges: new Map() },
  relate: null,
  recorded: false,
  onAsk: null,
});

export const useGenUi = (): GenUiContextValue => useContext(GenUiContext);

const isChip = (x: unknown): x is NodeChip => typeof x === 'object' && x !== null && 'label' in x && 'text' in x && typeof (x as NodeChip).id === 'string';

/** Walks the typed components defensively: a broken part must never stop the lookup. */
export function buildLookup(payload: Pick<UiPayload, 'components'>): Lookup {
  const nodes = new Map<NodeId, NodeChip>();
  const edges = new Map<EdgeId, EdgeChip>();
  const node = (n: unknown) => { if (isChip(n)) nodes.set(n.id, n); };
  const edge = (e: unknown) => { if (typeof e === 'object' && e !== null && typeof (e as EdgeChip).id === 'string' && 'src' in e) edges.set((e as EdgeChip).id, e as EdgeChip); };
  for (const c of (Array.isArray(payload.components) ? payload.components : []) as unknown[]) {
    try {
      const k = c as Record<string, any>;
      if (k?.kind === 'chain_card') for (const h of k['hops'] ?? []) { node(h.node); edge(h.edge); }
      else if (k?.kind === 'band_chart') for (const b of k['bars'] ?? []) node(b.node);
      else if (k?.kind === 'table') for (const r of k['rows'] ?? []) for (const cell of Object.values(r.cells ?? {})) node(cell);
      else if (k?.kind === 'mini_graph') { for (const n of k['nodes'] ?? []) node(n); for (const e of k['edges'] ?? []) edge(e); }
    } catch { /* a malformed part adds nothing */ }
  }
  return { nodes, edges };
}
