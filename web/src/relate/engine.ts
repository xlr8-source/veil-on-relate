// The Without-AI engine seam (design 5). A page asks `engineFor(health, backend, graph)` and gets the one thing that can answer the
// five templates there, and a plain word for who did the work (`ranBy`): Relate in this tab once it is wired and ready on the page's own
// snapshot (tabEngine.ts), the backend's typed tools on a local door, else the page's own walkers. The words around an answer come from ranBy:
// a time and "Relate ran it" are allowed only when ranBy starts with relate_ and ms is a number. Only the tab engine has `cypher` (tier 2, the model's own read-only query); no engine has a Cypher box for a visitor.
import type { Backend, GraphData, Health } from '../backend/types';
import { parseUiPayload, type EdgeChip, type NodeChip, type UiPayload } from '../contracts/ui';
import { RELATE_TAB_WIRED, type TabRuntime, type FixedRef, type RunResult } from '../core/relate';
import type { JsonObject } from '../contracts/common';
import type { StoreInfo } from '../core/relate/protocol';
import { chipsOf, createPageEngine, noticePayload } from './pageEngine';
import { createLocalWhole } from './wholeTab';
import { createTabEngine } from './tabEngine';
import { RESULT_TEXT, resolveValues, templateById, type TemplateArgs } from './templates';

export type RanBy = 'page' | 'relate_local' | 'relate_tab';
export interface SearchHit { id: string; label: 'Company'; text: string; sub: string | null }
export type { TemplateArgs };
export interface CompanyProfile {
  status: string | null;
  incorporated: string | null;
  accounts: string | null;
  sic: string[];
  activity: string[];
  address_shared: string | null;
  stakes: Record<string, string[]>;
}
export interface RelateResult {
  template: string; args: TemplateArgs; ui: UiPayload; ranBy: RanBy; ms: number | null;
  companyProfile?: CompanyProfile;
  /**
   * owner_view only, and only when Relate ran it (CONTROL-1087): the bands the store files on each link of the card's "who holds these companies" rows, by link id
   * (`r.bands`, for example ["votes_50_75"]). The page graph keeps no shares-or-votes split, so the page walkers give none and the card says no band for those rows.
   */
  linkBands?: Record<string, string[]>;
}
/**
 * The whole-graph questions (AI-REACH S1, wholeGraph.ts): four counts and lists, and a fixed mix of companies to open first. None needs a
 * company. S2 adds three that read officer links as well: top_officers, find_anyone (a name) and neighbours_of (one node's links). AI-BRAIN B3a adds
 * owner_view (one node's holdings, offices and holders, and who shares its companies) and company_view (a company's holders, sister companies and officers).
 */
export type WholeId = 'dataset_stats' | 'top_owners' | 'loops_anywhere' | 'held_outside_uk' | 'suggest_companies' | 'top_officers' | 'find_anyone' | 'neighbours_of'
  | 'owner_view' | 'company_view';
/**
 * A whole-graph answer. `template` is the WholeId. AI-BRAIN B1: on the tab engine, once Relate is ready on the page's snapshot, Relate ran it
 * (ranBy 'relate_tab', `ms` the engine time of that call's own queries); the local door reports relate_local for its own queries. On a page fallback or refusal, the page did the work
 * (ranBy 'page', `ms` null). `total` is the full count before the question's k or n cut the rows (a floor when `scope` says "at least");
 * `scope` is the one fixed sentence that says what was counted. A refused question has total 0 and scope ''.
 */
export interface WholeResult extends RelateResult { total: number; scope: string }
/** The page graph's own chips for some ids: what each node and link is called on this page. */
export interface Chips { nodes: NodeChip[]; edges: EdgeChip[] }
export interface RelateEngine {
  readonly ranBy: RanBy;
  /** Fixed report reads on the matching read-only tab store. Null means it is unavailable. */
  query?(ref: FixedRef, params: JsonObject, signal?: AbortSignal): Promise<RunResult | null>;
  /** didRunRelate is called only for a completed Relate read, including a search that found no rows. */
  search(q: string, k?: number, didRunRelate?: () => void): Promise<SearchHit[]>;
  run(id: string, args: TemplateArgs): Promise<RelateResult>;
  /**
   * The chips the page graph holds for these ids, in the order asked; an id it does not hold is left out. The agent's tools name every node
   * and link a result lights with it (AI-T2, order O-2), so the model can name each company of a chain the graph draws. Optional: an engine
   * with no graph to read leaves the names out.
   */
  chips?(nodes: readonly string[], edges: readonly string[]): Chips;
  /**
   * The one fixed control sentence of a company, read from the answering engine's links into it (AI-T2h, pageEngine.ts controlSentence): who
   * holds control and through what, or that no single person or company does. The agent's owners_of tool hands it to the model to copy.
   * Optional, as chips: an engine with no graph to read says nothing. null for an id that is not a company of the graph.
   */
  control?(company: string, source?: RanBy): string | null | Promise<string | null>;
  /**
   * A question about the whole graph the page shows, with no company (AI-REACH S1). Optional, as control: an engine with no graph to read has
   * none. Arguments are bounded and a bad one is refused with a notice, never clamped (wholeGraph.ts WHOLE_BOUNDS).
   */
  whole?(id: WholeId, args: TemplateArgs): Promise<WholeResult>;
  /**
   * Tier 2 (AI-BRAIN sec 3): a model-written read-only query, run by Relate in the tab (tabEngine.ts, the one caller of TabRuntime.free). Absent on the
   * page and local engines. A refused, timed-out or in-memory query comes back as one notice with no time; a run has result template `read_cypher`.
   */
  cypher?(statement: string): Promise<RelateResult>;
}

/** chips() over a graph that is indexed only when first asked (the tool engine reads the page graph only to name things). */
function lazyChips(data: GraphData): NonNullable<RelateEngine['chips']> {
  let read: NonNullable<RelateEngine['chips']> | null = null;
  return (nodes, edges) => {
    read ??= chipsOf({ nodes: new Map(data.nodes.map((n) => [n.id, n])), edges: new Map(data.edges.map((e) => [e.id, e])) });
    return read(nodes, edges);
  };
}

function createToolEngine(b: Backend, ranBy: 'relate_local', data: GraphData | null): RelateEngine {
  return {
    ranBy,
    ...(data ? { chips: lazyChips(data) } : {}),
    ...createLocalWhole(b, data),
    async search(q, k = 8, didRunRelate) {
      if (q.trim() === '') return [];
      const r = await b.tool('find_company', { q, k });
      const ids = (r.envelope.data as { matches?: unknown }).matches;
      if (r.envelope.ok && Array.isArray(ids)) didRunRelate?.();
      const known = new Map((data?.nodes ?? []).filter((n) => n.label === 'Company').map((n) => [n.id, n]));
      // find_company answers with ids only; a name is shown only for an id the page graph can name, and never for a Person or an Entity.
      return (Array.isArray(ids) ? ids : []).flatMap((id) => {
        const n = typeof id === 'string' ? known.get(id) : undefined;
        return n ? [{ id: n.id, label: 'Company' as const, text: n.text, sub: n.sub }] : [];
      });
    },
    async run(id, args) {
      const t = templateById(id);
      if (!t) throw new Error(`no template ${id}`);
      const r = resolveValues(t, args);
      if (!r.ok) return { template: id, args, ui: noticePayload(t.tool, 'refused', r.code, r.text), ranBy, ms: null };
      try {
        const res = await b.tool(t.tool, r.toolArgs);
        return { template: id, args, ui: parseUiPayload(res.ui), ranBy, ms: res.envelope.elapsed_ms };
      } catch {
        return { template: id, args, ui: noticePayload(t.tool, 'error', 'failed', RESULT_TEXT.failed), ranBy, ms: null };
      }
    },
  };
}

/**
 * The one engine of a page (RELATE-DESIGN sec 0): null while there is nothing to answer from (every engine needs the graph). In order:
 *  1. Relate in this tab (ranBy relate_tab), only when the tab runtime is wired, a runtime is given, the door is the page's (fixture or site),
 *     and the runtime is either ready on the page's own snapshot (sameStore) or still starting (its Run waits for it, tabEngine.ts). A failed
 *     runtime, or a ready one on another snapshot or dataset (a stale cached store), never answers.
 *  2. The local door: Relate behind the backend's typed tools (relate_local).
 *  3. Everything else, the site door with no tab runtime included (hosted.ts asks that way until R4): the page's own walkers. Nothing else
 *     may say "in your browser tab" (R2 W5b dropped the site door's tool engine that used the tab's name, DEV-1).
 */
export function engineFor(
  h: Health | null, b: Backend, data: GraphData | null, tabWired: boolean = RELATE_TAB_WIRED, tab: TabRuntime | null = null, onGiveUp?: () => void,
): RelateEngine | null {
  if (h?.door === 'local') return createToolEngine(b, 'relate_local', data);
  if (!data) return null;
  const page = createPageEngine(data);
  if (tabWired && tab && h && (h.door === 'fixture' || h.door === 'site')) {
    const st = tab.state();
    const starting = st.s === 'off' || st.s === 'loading' || st.s === 'restarting';
    if (starting || (st.s === 'ready' && sameStore(h, st.store, tab.dataset))) return createTabEngine(tab, data, { sha: h.store.sha, page, onGiveUp });
  }
  return page;
}

/** The tab's store is the snapshot the page draws: the same manifest sha as Health names, on the runtime's own dataset. */
export const sameStore = (h: Health, store: StoreInfo, dataset: TabRuntime['dataset']): boolean => store.manifest_sha256 === h.store.sha && store.dataset === dataset;
