import type { ChainCard, EdgeChip, Table } from '../contracts/ui';
// The model's tools (design sec 2): each typed tool of contracts/agent/chat.json is one call on the page's RelateEngine, so the agent
// queries the graph the page draws (today the page walkers, later Relate in the tab) and its highlights land. Input is checked against
// the tool's schema strictly; anything wrong is an error result (bad_args, refused, not_found, failed), never a throw.
// AI-T2 (order O-2): a result also carries the page graph's name for every node and link it lights (engine.chips), so the model gets the
// whole chain the graph draws (every company, entity and person in order, and the filed band of each link), not only the row's owner.
// AI-REACH S2: eight more tools, none of which needs a company (AI-BRAIN B1: on the tab engine each runs on Relate, wholeTab.ts). The five whole-graph walkers (dataset_stats, top_owners, loops_anywhere,
// held_outside_uk, suggest_companies) and the three of Orbit #406 that also read officer links (find_anyone, neighbours_of,
// top_officers) are each one `engine.whole` call; an engine with no whole gives the error `failed`. Their result carries `total` (the full
// count before k or n cut the rows) and `scope` (the one fixed sentence that says what was counted). find_anyone forgives
// case, Ltd or Limited and small typos (find.ts); when nothing matches it carries `suggest`, up to 5 near names.
// AI-BRAIN B3a: owner_view and company_view are two more whole-graph questions (wholeGraph.ts), recall_previous reads the page's session (session.ts),
// suggest_companies takes an intent, and find_company is no longer a tool: find_anyone is the one name lookup.
import type { RelateEngine, RelateResult, TemplateArgs, WholeId, WholeResult } from '../relate/engine';
import { checkArgs, TOOL_DEFS, type Args } from './toolSchema';
import { didYouMeanAnyone, findAnyone, hitsOf, type Hit } from './find';
import uiText from '../../../contracts/ui_text.json';
import { breakdown, chartOf, type By, type ChartInfo } from './breakdown';
import { insightFlags } from './insightFlags';
import { previousOfficers, previousSubjects, recallPrevious, type ContextOfficer, type Session } from './session';

export interface ToolError { code: string; message: string }
/**
 * The page graph's names for what a result lights, never a sub text: each node [id, label, name], each link [id, band, holder, held]
 * (holder the link's src, held its dst: AI-T2d gave the holder, AI-T2f the held end, so render.ts states both ends as the graph files them).
 */
export interface Named { nodes: [string, string, string][]; edges: [string, string | null, string, string, EdgeChip['type']][] }
/**
 * One tool call's outcome. `control` (owners_of only, AI-T2h): the engine's one fixed control sentence for the company asked about, which
 * render.ts hands to the model to copy.
 */
export interface ToolRun {
  name: string; ok: boolean; result: RelateResult | null; error: ToolError | null; named?: Named; control?: string;
  /** owners_of only: the chain card of the first owner whose path has two links or more (design OWNER-1041 sec 2.4). */
  chain?: ChainCard;
  /** A breakdown result: what the binder needs to draw bars from it (breakdown.ts). */
  chart?: ChartInfo;
  /** A successful tool with a completed Relate query, even if the query found no rows. */
  ranRelate?: true;
  /** A whole-graph tool: the full count before k or n cut the rows, and the one fixed sentence that says what was counted. */
  total?: number; scope?: string;
  /** A name search that found nothing: up to 5 names it may have meant, each [id, label, name]. */
  suggest?: [string, string, string][];
  subjects?: string[];
  contextOfficers?: ContextOfficer[];
}
type Call = (e: RelateEngine, a: Args, session?: Session) => Promise<RelateResult>;

const run = (template: string, args: (a: Args) => TemplateArgs): Call => (e, a) => e.run(template, args(a));
const whole = (id: WholeId, args: (a: Args) => TemplateArgs): Call => (e, a) => {
  if (typeof e.whole !== 'function') throw new Error('this engine has no whole-graph questions');
  return e.whole(id, args(a));
};

/** Tool name to engine call. Exactly the tools of chat.json (a test holds the two lists equal). */
export const TOOL_CALLS: Readonly<Record<string, Call>> = Object.freeze({
  owners_of: run('owners', (a) => ({ company: a.id!, n: a.max_depth! })),
  path_between: run('path', (a) => ({ a: a.a!, b: a.b! })),
  cycles_of: run('loops', (a) => ({ company: a.id! })),
  outside_uk: run('outside', (a) => ({ company: a.id! })),
  group_of: run('group', (a) => ({ company: a.id! })),
  dataset_stats: whole('dataset_stats', () => ({})),
  top_owners: whole('top_owners', (a) => ({ k: a.k! })),
  loops_anywhere: whole('loops_anywhere', (a) => ({ n: a.n! })),
  held_outside_uk: whole('held_outside_uk', (a) => ({ n: a.n! })),
  suggest_companies: whole('suggest_companies', (a) => ({ k: a.k!, intent: a.intent! })),
  find_anyone: (e: RelateEngine, a: Args) => findAnyone(e, a.q as string, a.k as number),
  neighbours_of: whole('neighbours_of', (a) => ({ id: a.id!, k: a.k! })),
  top_officers: whole('top_officers', (a) => ({ k: a.k! })),
  owner_view: whole('owner_view', (a) => ({ id: a.id!, k: a.k! })),
  company_view: whole('company_view', (a) => ({ id: a.id! })),
  breakdown: (e, a) => breakdown(e, a.by as By),
  insight_flags: (e, a) => insightFlags(e, a.id === undefined ? null : String(a.id), Number(a.k)),
  recall_previous: async (_e, _a, session) => recallPrevious(session),
  // tier 2: runTool has checked that the engine has the seam, so the `!` holds
  read_cypher: (e, a) => e.cypher!(a.query as string),
  // `present` ends the question: the loop binds it itself (present.ts) and never runs it as a call, so this entry only keeps the tool list and
  // this table equal; run by mistake it is a failed call.
  present: () => Promise.reject(new Error('present is bound by the loop')),
  // OWNER-1039: the loop runs the fixed profile set itself (profile.ts) and ends the answer, so this entry only keeps the two lists equal.
  company_profile: () => Promise.reject(new Error('company_profile is run by the loop')),
});

/**
 * Tier 2 limits for one question (design sec 3.1 wall 5): at most 3 read_cypher calls, and after 2 refused ones the tool is off for the rest of the
 * question. The loop makes one budget per question and passes it to every runTool; with none given there is no limit (tests of one call).
 */
export interface Tier2Budget { calls: number; refused: number }
export const newTier2Budget = (): Tier2Budget => ({ calls: 0, refused: 0 });
export const TIER2_MAX_CALLS = 3;
export const TIER2_MAX_REFUSED = 2;
const TIER2_NO_SEAM = 'Written queries are off here: this page has no Relate in the tab to run them. Use the fixed tools.';
const TIER2_REFUSED_OFF = 'Two written queries were refused, so written queries are off for the rest of this question. Use the fixed tools.';
const TIER2_CALLS_OFF = 'Three written queries have run for this question; that is all it gets. Use the fixed tools or answer from what you have.';

/** A Without AI result that is a refusal or a failure is one notice card (pageEngine noticePayload): read it as an error. */
function noticeError(r: RelateResult): ToolError | null {
  const c = r.ui.components[0];
  return c && c.kind === 'notice' && (c.level === 'refused' || c.level === 'error') ? { code: c.code, message: c.text } : null;
}

/** Every node and link id a result lights, in first-seen order: the page highlight, then each table row's hover chain. */
function litIds(r: RelateResult): { nodes: string[]; edges: string[] } {
  const nodes = new Set<string>(r.ui.sync.highlight.nodes);
  const edges = new Set<string>(r.ui.sync.highlight.edges);
  for (const c of r.ui.components) {
    if (c.kind !== 'table') continue;
    for (const row of c.rows) {
      const h = row.on_hover;
      if (h && h.do === 'highlight') {
        for (const n of h.nodes as string[]) nodes.add(n);
        for (const e of h.edges as string[]) edges.add(e);
      }
    }
  }
  return { nodes: [...nodes], edges: [...edges] };
}

/** The names of what a result lights, from the engine's graph; null when the engine has none or cannot say (the result still stands). */
function namesOf(engine: RelateEngine, r: RelateResult): Named | null {
  if (typeof engine.chips !== 'function') return null;
  try {
    const ids = litIds(r);
    const c = engine.chips(ids.nodes, ids.edges);
    return {
      nodes: c.nodes.map((n): [string, string, string] => [n.id, n.label, n.text]),
      edges: c.edges.map((e): [string, string | null, string, string, EdgeChip['type']] => [e.id, e.text, e.src, e.dst, e.type]),
    };
  } catch {
    return null;
  }
}

/**
 * The chain card of the first owners_of row whose path has two links or more, or null: built from the page graph's own chips, in the order that row lights them (owner first),
 * variant owners, and no worked-out band (the page never multiplies the register's bands). Null when the engine has no chips or cannot name every node and link of the path.
 */
function ownerChain(engine: RelateEngine, r: RelateResult): ChainCard | null {
  if (typeof engine.chips !== 'function') return null;
  const table = r.ui.components.find((c): c is Table => c.kind === 'table');
  const hover = table?.rows.map((row) => row.on_hover).find((h) => h && h.do === 'highlight' && h.edges.length >= 2);
  if (!hover || hover.do !== 'highlight') return null;
  try {
    const chips = engine.chips(hover.nodes, hover.edges);
    if (chips.nodes.length !== hover.nodes.length || chips.edges.length !== hover.edges.length || hover.nodes.length !== hover.edges.length + 1) return null;
    return {
      kind: 'chain_card', key: 'chain', title: uiText.titles.chain_card_owners, refs: { nodes: [...hover.nodes], edges: [...hover.edges] }, truncated: false, variant: 'owners', reason: null,
      layers: hover.edges.length, hops: chips.nodes.map((node, i) => ({ node, edge: chips.edges[i] ?? null })), effective: null,
    };
  } catch {
    return null;
  }
}

/** The engine's control sentence for a company (AI-T2h); null when the engine has none or cannot say (the result still stands). */
async function controlOf(engine: RelateEngine, id: string, source: RelateResult['ranBy']): Promise<string | null> {
  if (typeof engine.control !== 'function') return null;
  try {
    const c = await engine.control(id, source);
    return typeof c === 'string' && c !== '' ? c : null;
  } catch {
    return null;
  }
}

const asTuple = (h: Hit): [string, string, string] => [h.id, h.label, h.text];

/** The names a search that found nothing may have meant (up to 5), or none; never throws, and never a protected person (no search finds one). */
async function suggestFor(engine: RelateEngine, q: string): Promise<[string, string, string][]> {
  try {
    return (await didYouMeanAnyone(engine, q)).map(asTuple);
  } catch {
    return [];
  }
}

/** The full count and the scope sentence of a whole-graph result; nothing for any other result. */
function wholeBits(result: RelateResult): { total: number; scope: string } | null {
  const w = result as Partial<{ total: number; scope: string }>;
  return typeof w.total === 'number' && typeof w.scope === 'string' ? { total: w.total, scope: w.scope } : null;
}

/** Why read_cypher may not run now, in words for the model; null when it may. */
function tier2Stop(engine: RelateEngine, budget: Tier2Budget | undefined): string | null {
  if (typeof engine.cypher !== 'function') return TIER2_NO_SEAM;
  if (budget && budget.refused >= TIER2_MAX_REFUSED) return TIER2_REFUSED_OFF;
  if (budget && budget.calls >= TIER2_MAX_CALLS) return TIER2_CALLS_OFF;
  return null;
}

/** A result that is one refusal notice (the gate said no, the store is in memory): it counts toward the two refusals. */
const isRefusal = (r: RelateResult): boolean => { const c = r.ui.components[0]; return c !== undefined && c.kind === 'notice' && c.level === 'refused'; };

/** Run one tool call of the model. Never throws. */
export async function runTool(engine: RelateEngine, name: string, input: unknown, budget?: Tier2Budget, session?: Session): Promise<ToolRun> {
  const def = typeof name === 'string' ? TOOL_DEFS.get(name) : undefined;
  const call = def && Object.hasOwn(TOOL_CALLS, name) ? TOOL_CALLS[name] : undefined;
  if (!def || !call) return { name, ok: false, result: null, error: { code: 'refused', message: 'There is no tool by that name.' } };
  const args = checkArgs(def, input);
  if (typeof args === 'string') return { name, ok: false, result: null, error: { code: 'bad_args', message: args } };
  if (name === 'read_cypher') {
    const stop = tier2Stop(engine, budget);
    if (stop !== null) return { name, ok: false, result: null, error: { code: 'refused', message: stop } };
    if (budget) budget.calls++;
  }
  try {
    const result = await call(engine, args, session);
    if (name === 'read_cypher' && budget && isRefusal(result)) budget.refused++;
    const err = noticeError(result);
    const ranRelate = err === null
      && (result.ranBy === 'relate_tab' || result.ranBy === 'relate_local') && typeof result.ms === 'number' && Number.isFinite(result.ms) && result.ms >= 0;
    const named = err === null ? namesOf(engine, result) : null;
    const control = err === null && name === 'owners_of' ? await controlOf(engine, String(args.id), result.ranBy) : null;
    const chain = err === null && name === 'owners_of' ? ownerChain(engine, result) : null;
    const chart = err === null && name === 'breakdown' ? chartOf(result) : null;
    const bits = err === null ? wholeBits(result) : null;
    const none = bits !== null && bits.total === 0 && name === 'find_anyone';
    const suggest = err === null && none ? await suggestFor(engine, String(args.q)) : [];
    const subjects = name === 'recall_previous' ? previousSubjects(session) : [];
    const contextOfficers = name === 'find_anyone' && (bits?.total ?? 0) > 1
      ? previousOfficers(session, new Set(hitsOf(result as WholeResult).map((h) => h.id))) : [];
    const run: ToolRun = named ? { name, ok: true, result, error: null, named } : { name, ok: err === null, result, error: err };
    return { ...run, ...(ranRelate ? { ranRelate: true } : {}), ...(control === null ? {} : { control }), ...(chain ? { chain } : {}), ...(chart ? { chart } : {}), ...(bits ?? {}),
      ...(suggest.length > 0 ? { suggest } : {}), ...(subjects.length ? { subjects } : {}), ...(contextOfficers.length ? { contextOfficers } : {}) };
  } catch {
    return { name, ok: false, result: null, error: { code: 'failed', message: 'The tool failed to run.' } };
  }
}
