// The analytics contract for Insights, the Company dossier and Built on Relate (PAGES-P0; arch note sec 4, names, types and paths binding).
// Ints and strings only, in every artefact. Where this file differs from the arch note, the Orbit PAGES-UX rulings won (see the P0 report).
import type { JsonObject } from '../contracts/common';
import type { BandValue, EdgeChip, EdgeId, NodeChip, NodeId, UiPayload } from '../contracts/ui';
import type { GraphData } from '../backend/types';
import type { GraphIndex } from '../graph/logic';
import type { DatasetId } from '../data/datasets';

export const INSIGHTS_FORMAT = 'ubograph-insights/1';
export const FACTS_FORMAT = 'ubograph-facts/1';
export const RUNS_FORMAT = 'ubograph-relate-runs/1';
export const QUERIES_FORMAT = 'ubograph-analytics-queries/1';
export const FEATURES_FORMAT = 'ubograph-relate-features/1';
export const CAPABILITIES = ['path_query', 'shortest_path', 'one_hop', 'index_lookup', 'vector_search', 'fulltext_search', 'aggregation', 'geospatial', 'read_only_guard'] as const;
export type Capability = (typeof CAPABILITIES)[number];
export const COMPANY_QUERIES = ['company_facts', 'holders', 'owners', 'loops', 'outside', 'group', 'similar_names'] as const;
export type CompanyQueryId = (typeof COMPANY_QUERIES)[number];
/** `path` and `search` are one recorded example each (Orbit PAGES-UX Q2): "How two companies link" and "Find a company by name". */
export const DATASET_QUERIES = ['ubo_paths', 'cycles_all', 'offshore_paths', 'company_links', 'no_controller', 'counts', 'path', 'search'] as const;
export type DatasetQueryId = (typeof DATASET_QUERIES)[number];
export const NODE_QUERIES = ['officers_of', 'siblings', 'co_officed', 'holds_person', 'controls_down_person', 'roles_of_person', 'co_officers_person', 'holds_entity', 'controls_down_entity', 'roles_of_entity', 'co_officers_entity', 'shares_with_person', 'held_facts', 'holders_up_entity', 'entity_facts', 'country_peers'] as const;
export type NodeQueryId = (typeof NODE_QUERIES)[number];
export type QueryId = CompanyQueryId | DatasetQueryId | NodeQueryId;

export interface DatasetRef { id: DatasetId; kind: 'invented'; manifest_sha256: string; slice_rule: null }
export interface AnalyticsQuery { id: QueryId; scope: 'dataset' | 'company' | 'node'; capability: Capability; text: string; params: JsonObject; shaping: string[] }

// ---- the Run on Relate element's data (N-REL). One shape for every analytic on all three pages. The full Cypher is always shown: no expanded or collapsed state (Orbit Q1).
/** not_built: nothing runs for this yet (agent lock, address map); the element shows no query, rows or time. */
export type RunState = 'recorded' | 'live' | 'not_run' | 'not_built';
export type RunWhere = 'build' | 'local' | 'tab';
export interface RelateRun {
  /** name and text are null and '' only when state is not_built. text = exactly what Relate ran (template tokens filled). */
  query: { name: QueryId | null; text: string; params: JsonObject };
  capability: Capability;
  state: RunState;
  where: RunWhere | null;                                        // null when not_run or not_built
  rows: number | null;                                           // rows Relate returned (before shaping); null when not_run or not_built
  ms: number | null;                                             // measured; from `us` / 1000; null when not_run or not_built
  relate: string | null;                                         // engine version, e.g. "1.0.1"
  at: string | null;                                             // data date for recorded runs (yyyy-mm-dd)
  shaping: string[];                                             // what the page did with the rows, plain words
  matches: 'checked' | null;                                     // 'checked' only where a test proves page result == Relate result
  not_run_reason: 'too_slow' | null;                             // 'too_slow' exactly when state is not_run; not_built is the state itself and has no reason
}

// ---- Insights
export type BlockStatus = 'ok' | 'empty';
export interface Block<T> { id: string; query: DatasetQueryId; status: BlockStatus; total: number; notes: string[]; items: T[] }
export interface PersonRef { key: string; text: string; sub: string | null }
export interface UboCompany { company: NodeId; band: BandValue; layers: number; majority: boolean }
export interface UboRow { rank: number; person: PersonRef; companies: number; majority: number; items: UboCompany[]; items_total: number }
export interface LoopRow { size: number; nodes: NodeId[]; edges: EdgeId[] }
export interface CountryRow { country: string; class: 'cd_ot' | 'foreign' | 'other'; companies: number; owners: number }
export interface OffshoreChain { top: NodeId; company: NodeId; nodes: NodeId[]; edges: EdgeId[]; layers: number }
export interface OffshoreView { by_country: CountryRow[]; longest: OffshoreChain[] }
export interface GroupRow { key: string; label: NodeId; members: number; sample: NodeId[]; cut_below: number | null }
export interface StatementRow { code: string; companies: number }
export interface InsightCounts { companies: number; persons: number; entities: number; controls: number; loops: number; companies_in_loops: number; offshore_companies: number; groups: number; no_identified_controller: number }
export interface Insights {
  format: typeof INSIGHTS_FORMAT; dataset: DatasetRef; counts: InsightCounts;
  nodes: Record<NodeId, NodeChip>; edges: Record<EdgeId, EdgeChip>;
  blocks: { ubo_ranking: Block<UboRow>; loops: Block<LoopRow>; offshore: Block<OffshoreView>; groups: Block<GroupRow>; unidentified: Block<StatementRow> };
}
export type InsightBlockId = keyof Insights['blocks'];

// ---- Facts and runs
export interface CompanyFacts {
  status: string; category: string | null; incorporated: string | null; sic: string[]; statements: string[];
  address_shared: '1' | '2-4' | '5-19' | '20+' | null; origin: string | null;
  loop?: 1; group?: [string, number]; similar?: [NodeId, number][]; cut_below?: number;
}
export interface PersonFacts { reach?: number; not_ranked?: 1; protected?: 1 }
export interface Facts {
  format: typeof FACTS_FORMAT; dataset: DatasetRef;
  companies: Record<NodeId, CompanyFacts>; persons: Record<NodeId, PersonFacts>; entities: Record<NodeId, { unnamed?: 1 }>;
  reach: Record<string, NodeId[]>;
}
export interface Runs {
  format: typeof RUNS_FORMAT; dataset: DatasetRef; engine: 'relate-db'; relate: string; where: 'build'; at: string;
  dataset_runs: Partial<Record<DatasetQueryId, { rows: number; us: number }>>;
  /** The parameters of the recorded one-example runs (`path`: a and b, `search`: q). Absent when no run needs any. Added for Orbit PAGES-UX Q2. */
  dataset_params?: Partial<Record<DatasetQueryId, JsonObject>>;
  company_order: CompanyQueryId[];
  company_runs: Record<NodeId, ([number, number] | [null, null])[]>;
}

// ---- Dossier (pure view model; P2 builds it, P4 draws it)
export interface World { dataset: DatasetRef; graph: GraphData; index: GraphIndex; facts: Facts; runs: Runs | null }
export type PscLabel = 'ubo' | 'connected' | 'not_ranked' | 'protected';
export interface PscRow { person: NodeChip; edge: EdgeChip; band: BandValue; label: PscLabel; also: NodeId[] }   // also: same reach group, this dataset, never for not_ranked
export interface HolderRow { holder: NodeChip; edge: EdgeChip; band: BandValue; kind: 'person' | 'company' | 'entity' }
export const SIGNAL_CODES = ['no_psc_registered', 'psc_statement', 'undisclosed_controller', 'single_controller_75', 'chain_depth_3plus', 'in_cycle',
  'controlled_through_loop', 'control_outside_uk', 'controller_unnamed', 'address_shared_20plus', 'status_not_active', 'slice_edge'] as const;
export type SignalCode = (typeof SIGNAL_CODES)[number];
export interface Signal { code: SignalCode; arg: string | null; text: string; refs: { nodes: NodeId[]; edges: EdgeId[] } }
export interface SimilarRow { node: NodeChip; score: number }   // per-mille, >= 900
export type DossierBlockId = 'facts' | 'holders' | 'pscs' | 'owners' | 'loops' | 'outside' | 'group' | 'similar' | 'signals';
export interface DossierBlock { id: DossierBlockId; status: 'ok' | 'empty' | 'truncated'; ui: UiPayload | null; run: RelateRun }
export interface Dossier {
  dataset: DatasetRef; company: NodeChip; facts: CompanyFacts;
  holders: HolderRow[]; pscs: PscRow[]; signals: Signal[]; similar: SimilarRow[];
  blocks: Record<DossierBlockId, DossierBlock>;
}
export type DossierResult = { ok: true; dossier: Dossier } | { ok: false; code: 'bad_number' | 'not_in_dataset' };

// ---- Built on Relate
export type FeatureRuns = 'tests' | 'build' | 'local' | 'tab';
export interface RelateFeature { id: string; feature: string; capability: Capability; queries: QueryId[] | string[]; runs: FeatureRuns[]; proof: string[]; status: 'shipped' | 'not_built' }
export interface PageMeasure { label: string; value: number; unit: 'ms' | 'nodes' | 'links' | 'bytes'; measured_by: 'page' }
