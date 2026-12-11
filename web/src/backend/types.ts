// The one front-end seam. Pages import only `Backend`; a door is one factory call:
// fixture (sample data, here), local (HTTP to a future `ubograph serve`, S3g, not built), tab (Relate WASM plus the TS port, S3i).
import type { Envelope, JsonObject, Replay } from '../contracts';
import type { BoundView } from '../agent/viewParts';
import type { Command, EdgeChip, NodeChip, UiPayload } from '../contracts/ui';
import type { KeyStore } from '../agent/keyStore';

export type Door = 'fixture' | 'local' | 'site';
export type AgentMode = 'byok' | 'hosted' | 'replay_only';
export type AgentSource = 'byok' | 'hosted' | 'replay';

export interface Health {
  door: Door;
  store: { sha: string; counts: Record<string, number> };
  agent: AgentMode;
  relate: string;
}

/** The graph carries officer details alongside the shared UI chip fields. Older graph files may omit them. */
export interface GraphEdgeChip extends EdgeChip {
  role?: string | null;
  role_class?: string | null;
  appointed_on?: string | null;
}

/** Integer coordinates (the float rule), one [x, y] per node id. */
export interface GraphData { nodes: NodeChip[]; edges: GraphEdgeChip[]; layout: Record<string, [number, number]> }

export interface ToolResult { envelope: Envelope; ui: UiPayload }

/**
 * ViewState of DN 16.5 (graph_commands.schema.json, S2h). Only the fields the shell reads are typed; the rest passes
 * through untouched until S2h freezes the schema and S3c tightens this.
 */
export interface ViewState {
  v: 1;
  caption: string;
  nodes: string[];
  edges: string[];
  highlight: { nodes: string[]; edges: string[]; style: 'plain' | 'glow' };
  focus: string | null;
  [more: string]: unknown;
}

export type ExploreSource = 'grammar' | 'llm' | 'agent';
export interface ExploreStep {
  envelopes: Envelope[]; state: ViewState; ui: UiPayload; source: ExploreSource;
  /** Whole seconds the panel holds the field before the next question (a 429 from the hosted door, AI-T1). Absent: no wait. Never an automatic resend. */
  cooldown?: number;
  /** The composed view of a live answer (the model's bound `present`, or the default view of its results): the chat draws it in place of the answer and result cards. */
  view?: BoundView;
  /** OWNER-1068: the paragraph of verified facts the chat draws above the answer's cards, composed by the page from its fixed reads (agent/summary.ts); absent where nothing was read about the data. */
  summary?: string;
  /** OWNER-1040: the introduction answer carries three questions from the open file; the chat draws them as chips under the card. */
  examples?: string[];
}

/** What the evidence checker (S2b) said about an answer. Opaque here; S3c reads the claims from `ui`. */
export type CheckResult = JsonObject;
export interface AgentRun { replay: Replay; check: CheckResult | null; ui: UiPayload; agent: AgentSource }

/** `recorded` marks an example that is one recorded answer (OWNER-1034 B): its answer turn is labelled as such. Absent on every other example. */
export interface ReplayIndexItem { id: string; question: string; recorded?: true }
export interface ReplayIndex { items: ReplayIndexItem[] }

export type TryAskingRoute = 'grammar' | 'cypher' | 'translate' | 'agent';
export interface TryAskingItem { id: string; text: string; chip: string; category: string; route: TryAskingRoute; show_chip: boolean }
export interface TryAsking { format: 'ubograph-try-asking/1'; items: TryAskingItem[] }

export interface Backend {
  health(): Promise<Health>;
  graph(): Promise<GraphData>;
  tool(name: string, args: JsonObject): Promise<ToolResult>;
  explore(input: { text?: string; command?: Command }): Promise<ExploreStep>;
  /** Start a fresh Ask conversation and return a function that restores its previous context for Undo. */
  resetChat?(): () => void;
  ask(question: string): Promise<AgentRun>;
  replays(): Promise<ReplayIndex>;
  replay(id: string): Promise<AgentRun>;
  tryAsking(): Promise<TryAsking>;
  /**
   * A door whose Health can change while the page is open says so here (STEP3 S4, design sec 3): the hosted door after a hard failure
   * (agent 'replay_only' for the rest of the page session). Returns the function that ends the subscription. Doors without it never change.
   */
  subscribe?(fn: (h: Health) => void): () => void;
  /** AI-KEY-954: the visitor's own AI key, on a door that can take one (keyDoor.ts). Absent, the page offers no key (a hosted build). */
  keys?: KeyStore;
  /**
   * OWNER-1039: the same door over an uploaded file, so Ask runs on the file with the visitor's own key. `file` is that file's store line and graph. Only a door that takes the
   * visitor's own key has it; a door without it keeps a file on the recorded examples (byod/loaded.ts).
   */
  over?(file: { store: Health['store']; graph: GraphData }): Backend;
}
