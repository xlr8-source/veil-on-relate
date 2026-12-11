// The whole-graph questions on the page engine (AI-REACH S1, reports/AI-REACH-DESIGN.md sec 1): how big is the graph, who holds the
// most companies, are there ownership loops anywhere, which companies are held from outside the UK, and a fixed mix of companies to open
// first. AI-REACH S2 (Orbit #406) adds three that read officer links too: who is an officer of the most companies, a name search
// over companies, people and entities, and every link that touches one node. Pure walkers over a GraphIndex (no DOM, no clock, no
// randomness: the same graph gives the same rows in the same order), then a ubograph-ui/1 payload built from the page's own words
// (contracts/ui_text.json, agent.whole). Nothing in the walkers runs a query: a Cypher card shows the fixed query the answer stands for.
// AI-BRAIN B1 (RELATE-RUNS-ALL): the answers are shaped from a WholeSource. The page source is these walkers (ranBy 'page', no time); the tab
// source (wholeTab.ts) gets the same inputs from the fixed texts Relate runs in the visitor's tab (ranBy 'relate_tab', the engine time of
// THAT call). Relate picks the rows, the page shapes them with the functions below, so an answer is the same whoever ran it
// (wholeTab.equality.test.ts). `args` are bounded and refused, never clamped.
// Which links each question read is said in render.ts (links_read): the ownership walkers read control links only, top_officers reads
// officer links only, neighbours_of and dataset_stats read both. A protected person is already masked in the graph's own names (D-30).
import uiText from '../../../contracts/ui_text.json';
import { QUERIES } from '../analytics/runs';
import { HELPER_TEXTS } from '../core/relate/exec';
import type { Action, Cell, Component, CypherBlock, NodeChip, Table, TableRow, UiPayload } from '../contracts/ui';
import type { GraphIndex } from '../graph/logic';
import type { CompanyProfile, RanBy, RelateEngine, WholeId, WholeResult } from './engine';
import { hasBoardRight } from '../genui/psc';
import { controlSentence, noticePayload, resultComponent, uiPayload } from './pageEngine';
import { RESULT_TEXT, fill, templateById, type TemplateArgs } from './templates';
import { UNNAMED, fold, isUnnamedText } from './search';
import { MAX_DEPTH, MAX_LOOPS, MAX_CHAINS, entityCountry, outsideUk, type ChainItem, type Found } from './walk';

export const WHOLE_IDS: readonly WholeId[] = [
  'dataset_stats', 'top_owners', 'loops_anywhere', 'held_outside_uk', 'suggest_companies', 'top_officers', 'find_anyone', 'neighbours_of',
  'owner_view', 'company_view',
];

/** The one number each question takes, with its bounds and default. dataset_stats takes nothing. Outside the bounds is refused. */
export const WHOLE_BOUNDS = {
  top_owners: { key: 'k', min: 1, max: 100, default: 10 },
  loops_anywhere: { key: 'n', min: 1, max: 20, default: 5 },
  held_outside_uk: { key: 'n', min: 1, max: 50, default: 10 },
  suggest_companies: { key: 'k', min: 1, max: 10, default: 5 },
  top_officers: { key: 'k', min: 1, max: 100, default: 10 },
  find_anyone: { key: 'k', min: 1, max: 300, default: 5 }, // the model's tool takes at most 10 (chat.json); the near-name search asks for 300 candidates
  neighbours_of: { key: 'k', min: 1, max: 50, default: 20 },
  owner_view: { key: 'k', min: 1, max: 50, default: 12 }, // how many rows of each part of the view are shown (holdings, offices, holders, shared companies)
} as const;
/** The one text a question needs besides its number: a name to look for, or the id of the node to read. At most TEXT_MAX characters. */
const TEXT_KEY = { find_anyone: 'q', neighbours_of: 'id', owner_view: 'id', company_view: 'id' } as const;
/** The six ways suggest_companies can lead (AI-BRAIN B3a): which of the four lists comes first. `any` is the mix as it always was. */
export const INTENTS = ['any', 'loops', 'abroad', 'deep', 'board', 'uk'] as const;
export type Intent = (typeof INTENTS)[number];
/** The most rows company_view shows in each part; the real count is always said. */
export const COMPANY_VIEW_ROWS = 20;
const TEXT_MAX = 120;
/** The graph's own placeholder for a protected person (D-30): such a node has no name to find, so no name search offers it. */
const PROTECTED = 'Protected person';
// UNNAMED (search.ts): what the page graph shows for an entity whose name the register does not publish. The store holds no name for it, so
// Relate cannot match it by name; it is a placeholder, not a name, so no name search offers it (AI-BRAIN B1: found by the parity test on the
// needle "a", 35 of 7,173 matches, and made the rule on both engines so they agree). A search for the placeholder text itself gets one plain
// answer (FIX-1, anyoneAnswer).

const ENTITY_COUNTRIES = HELPER_TEXTS.entity_countries;
const TOP_HOLDERS = HELPER_TEXTS.top_holders;

const W = (uiText as unknown as {
  columns: Record<string, string>;
  agent: { whole: {
    title: Record<string, string>; scope: Record<string, string>; fact: Record<string, string>; shaping: Record<string, string>;
    empty: Record<string, string>; refused: Record<string, string>; col: Record<string, string>; reason: Record<string, string>; link: Record<string, string>;
    view: Record<'shares' | 'sister' | 'none', string>;
  } };
}).agent.whole;
const COLUMNS = (uiText as unknown as { columns: Record<string, string> }).columns;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const uniq = (xs: Iterable<string>) => [...new Set(xs)].sort(cmp);
const isCompany = (index: GraphIndex, id: string) => index.nodes.get(id)?.label === 'Company';

// ------------------------------------------------------------------------------------------------------------------- walkers

export interface Fact { key: 'companies' | 'people' | 'entities' | 'control_links' | 'officer_links' | 'countries'; value: number }

const US = 'United States';
const US_STATES = [
  'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'District of Columbia', 'Florida', 'Georgia',
  'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota',
  'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina',
  'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah',
  'Vermont', 'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming',
];
/**
 * The one small fixed table that puts spellings of a country under one name (Orbit), for the countries fact only. Keys are lower case.
 * Today it names the United States: its usual spellings, each US state, and "State of <state>". Any other spelling stays as written.
 */
export const COUNTRY_ALIASES: ReadonlyMap<string, string> = new Map<string, string>([
  ...['united states', 'united states of america', 'usa', 'u.s.a.', 'u.s.a', 'us', 'u.s.', 'america'].map((k): [string, string] => [k, US]),
  // bare "Georgia" is also a country, so it stays as written; only "State of Georgia" is the US state
  ...US_STATES.flatMap((st): [string, string][] => (st === 'Georgia' ? [[`state of ${st.toLowerCase()}`, US]] : [[st.toLowerCase(), US], [`state of ${st.toLowerCase()}`, US]])),
]);

/** One country as the page counts it: its name, every raw spelling an entity states for it (each one once, sorted), and how many entities state it. */
export interface CountryGroup { country: string; spellings: string[]; entities: number }

/**
 * The countries owner entities are registered in, grouped. Each distinct spelling as written is in exactly one group. Spellings that differ
 * only in case are one group (so are those the alias table names); a group's name is the table's name, else its most common spelling (ties:
 * the lowest). Most entities first, then name. People carry no country on the page, and an entity that states none is in no group.
 */
export function countryGroups(index: GraphIndex): CountryGroup[] {
  const spellings = new Map<string, number>();
  for (const n of index.nodes.values()) {
    const raw = entityCountry(n);
    if (raw !== null) spellings.set(raw, (spellings.get(raw) ?? 0) + 1);
  }
  return groupCountries(spellings);
}

/**
 * The grouping of countryGroups from the count of entities per spelling (the page walks its nodes for it; Relate's entity_countries rows are
 * the same table). A spelling is trimmed as entityCountry trims it; an empty or absent one is in no group (Relate's row with no country).
 */
export function groupCountries(counts: Iterable<readonly [string | null, number]>): CountryGroup[] {
  const groups = new Map<string, { alias: string | null; spell: Map<string, number> }>(); // group key -> raw spelling -> entities
  for (const [rawIn, k] of counts) {
    const raw = rawIn === null ? '' : rawIn.trim();
    if (raw === '') continue;
    const lower = raw.toLowerCase();
    const alias = COUNTRY_ALIASES.get(lower) ?? null;
    const g = groups.get(alias ?? lower) ?? { alias, spell: new Map<string, number>() };
    g.spell.set(raw, (g.spell.get(raw) ?? 0) + k);
    groups.set(alias ?? lower, g);
  }
  return [...groups.values()].map(({ alias, spell }): CountryGroup => {
    const common = [...spell].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]))[0]![0];
    return { country: alias ?? common, spellings: [...spell.keys()].sort(cmp), entities: [...spell.values()].reduce((a, b) => a + b, 0) };
  }).sort((a, b) => b.entities - a.entities || cmp(a.country, b.country));
}

/** Nodes by label, links by type, and the countries the entities state (grouped, countryGroups). People carry no country. */
export function datasetFacts(index: GraphIndex): Fact[] {
  let companies = 0, people = 0, entities = 0, control = 0, officer = 0;
  for (const n of index.nodes.values()) {
    if (n.label === 'Company') companies++;
    else if (n.label === 'Person') people++;
    else entities++;
  }
  for (const e of index.edges.values()) if (e.type === 'CONTROLS') control++; else officer++;
  return factsOf({ companies, people, entities, control, officer }, countryGroups(index).length);
}

/** The six facts, in order, from the five counts and the number of country groups (shared by the page walk and the Relate rows). */
export function factsOf(c: { companies: number; people: number; entities: number; control: number; officer: number }, countries: number): Fact[] {
  return [
    { key: 'companies', value: c.companies }, { key: 'people', value: c.people }, { key: 'entities', value: c.entities },
    { key: 'control_links', value: c.control }, { key: 'officer_links', value: c.officer }, { key: 'countries', value: countries },
  ];
}

export interface Holder { id: string; held: number }

/** Every holder of any kind with the number of distinct companies it holds directly over CONTROLS: most first, then by id. */
export function holderCounts(index: GraphIndex): Holder[] {
  const held = new Map<string, Set<string>>();
  for (const list of index.outControls.values()) {
    for (const e of list) {
      if (!index.nodes.has(e.src) || !isCompany(index, e.dst)) continue;
      const s = held.get(e.src);
      if (s) s.add(e.dst); else held.set(e.src, new Set([e.dst]));
    }
  }
  return [...held].map(([id, s]) => ({ id, held: s.size })).sort((a, b) => b.held - a.held || cmp(a.id, b.id));
}

/** Every officer of any kind with the number of distinct companies it is an officer of, over OFFICER_OF links only: most first, then by id. */
export function officerCounts(index: GraphIndex): Holder[] {
  const held = new Map<string, Set<string>>();
  for (const e of index.edges.values()) {
    if (e.type !== 'OFFICER_OF' || !index.nodes.has(e.src) || !isCompany(index, e.dst)) continue;
    const s = held.get(e.src);
    if (s) s.add(e.dst); else held.set(e.src, new Set([e.dst]));
  }
  return [...held].map(([id, s]) => ({ id, held: s.size })).sort((a, b) => b.held - a.held || cmp(a.id, b.id));
}

/** How a node on the far end of a link stands to the node asked about, in the order rows are given. */
export type Relation = 'holds' | 'officer_of' | 'held_by' | 'has_officer';
const RELATIONS: readonly Relation[] = ['holds', 'officer_of', 'held_by', 'has_officer'];
export interface Neighbour { id: string; relation: Relation; edge: string; band: string | null }

/**
 * Every link that touches a node, over BOTH link types, one entry per link, the node on the far end and how it stands to this one: it holds this
 * one (a CONTROLS link in; the band says what is held, a control link such as significant influence is not ownership), it is an officer of this one (OFFICER_OF in), it is held by this one (CONTROLS out), or it has this one as an officer
 * (OFFICER_OF out). Owners first, then officers, then the held, then the officer-of; each by name, then id, then link id. A link whose far end
 * is not a node of the graph, and a link from a node to itself, are left out. null when the node is not in the graph.
 */
export function neighboursOf(index: GraphIndex, id: string): { rows: Neighbour[]; control: number; officer: number } | null {
  if (!index.nodes.has(id)) return null;
  return shapeNeighbours(index, id, index.incident.get(id) ?? []);
}

/**
 * A link as the neighbour rows need it: its id, both ends, its type and its band words (null for an officer link). `bands` is what Relate files on the link (`r.bands`:
 * shares_, votes_, appoints_directors, significant_influence), read only from a Relate row that carries it; the page graph keeps the words alone, so the page walkers give none.
 */
export interface NeighbourLink { id: string; src: string; dst: string; type: string; text: string | null; bands?: readonly string[] | null }

/**
 * The rows of neighboursOf from the links that touch the node: the page's incident edges, or Relate's nbr_typed_out and nbr_typed_in rows
 * (each link once: a link from the node to itself comes back from both queries and is dropped as the page drops it).
 */
export function shapeNeighbours(index: GraphIndex, id: string, links: readonly NeighbourLink[]): { rows: Neighbour[]; control: number; officer: number } {
  const rows: Neighbour[] = [];
  for (const e of links) {
    const out = e.src === id;
    const other = out ? e.dst : e.src;
    if (other === id || !index.nodes.has(other)) continue;
    const control = e.type === 'CONTROLS';
    rows.push({ id: other, relation: control ? (out ? 'held_by' : 'holds') : (out ? 'has_officer' : 'officer_of'), edge: e.id, band: control ? e.text : null });
  }
  const name = (n: string) => index.nodes.get(n)?.text ?? n;
  rows.sort((a, b) => RELATIONS.indexOf(a.relation) - RELATIONS.indexOf(b.relation) || cmp(name(a.id), name(b.id)) || cmp(a.id, b.id) || cmp(a.edge, b.edge));
  const control = rows.filter((r) => r.relation === 'holds' || r.relation === 'held_by').length;
  return { rows, control, officer: rows.length - control };
}

/** A node of the graph with its name folded for matching; a protected person and an entity with no published name have no name and are left out. */
export interface Findable { node: NodeChip; name: string; num: string }
export const findableNodes = (index: GraphIndex): Findable[] =>
  [...index.nodes.values()].filter((n) => n.text !== PROTECTED && n.text !== UNNAMED)
    .map((n) => ({ node: n, name: fold(n.text), num: n.label === 'Company' && n.sub ? fold(n.sub) : '' }));

/**
 * The companies, people and entities whose name matches `q`, best first: a company number exactly, a name that starts with it, a name with a
 * word that starts with it, a name that holds it. Then by name, then id. Case, accents and runs of spaces do not matter (search.ts fold).
 */
export function matchAnyone(list: readonly Findable[], q: string): NodeChip[] {
  const needle = fold(q);
  if (needle === '') return [];
  const scored: { node: NodeChip; rank: number; name: string }[] = [];
  for (const f of list) {
    let rank = -1;
    if (f.num !== '' && f.num === needle) rank = 0;
    else if (f.name.startsWith(needle)) rank = 1;
    else if (f.name.split(' ').some((w) => w.startsWith(needle))) rank = 2;
    else if (f.name.includes(needle) || (f.num !== '' && f.num.includes(needle))) rank = 3;
    if (rank >= 0) scored.push({ node: f.node, rank, name: f.name });
  }
  return scored.sort((a, b) => a.rank - b.rank || cmp(a.name, b.name) || cmp(a.node.id, b.node.id)).map((s) => s.node);
}

export interface Loops { items: ChainItem[]; total: number; truncated: boolean }

/**
 * Every ownership loop in the graph, each once (a loop seen from three companies is one loop): it starts at its smallest company id and names
 * the companies round it, no inner company twice. Fewest layers first, then by edge ids read from the start. Only a company with a company
 * link in and one out can be on a loop, so the walk is only over those. When more than MAX_LOOPS loops are found, the layers are counted from
 * the shortest up to the first layer that passes the cap: `total` is a floor (the loops of those layers), `truncated` is true. The same
 * happens, with the loops found so far, if the walk hits MAX_CHAINS before it ends.
 */
export function loopsAnywhere(index: GraphIndex, maxDepth: number = MAX_DEPTH): Loops {
  const into = new Set<string>();
  const outOf = new Set<string>();
  for (const list of index.outControls.values()) {
    for (const e of list) if (isCompany(index, e.src) && isCompany(index, e.dst)) { outOf.add(e.src); into.add(e.dst); }
  }
  const onLoop = [...outOf].filter((id) => into.has(id)).sort(cmp);
  const next = new Map(onLoop.map((id) => [id, (index.outControls.get(id) ?? []).filter((e) => into.has(e.dst) && outOf.has(e.dst))]));
  const found: ChainItem[] = [];
  let guard = false;
  for (const start of onLoop) {
    if (guard) break;
    const nodes = [start];
    const edges: string[] = [];
    const go = (at: string): void => {
      for (const e of next.get(at) ?? []) {
        if (guard) return;
        if (e.dst === start) {
          if (found.length >= MAX_CHAINS) { guard = true; return; }
          found.push({ top: start, nodes: [...nodes, start], edges: [...edges, e.id], layers: edges.length + 1, eff: null });
        } else if (e.dst > start && edges.length + 2 <= maxDepth && !nodes.includes(e.dst) && next.has(e.dst)) {
          nodes.push(e.dst);
          edges.push(e.id);
          go(e.dst);
          edges.pop();
          nodes.pop();
        }
      }
    };
    go(start);
  }
  return finishLoops(found, guard);
}

/**
 * The loops of loopsAnywhere once they are found: fewest layers first, then by edge ids read from the start; at most MAX_LOOPS kept, with the
 * cut counted by layers (see loopsAnywhere). `guard` is the walk's own flag that it stopped early. Shared by the page walk and the Relate rows.
 */
export function finishLoops(found: ChainItem[], guard: boolean): Loops {
  found.sort((x, y) => x.layers - y.layers || cmp(x.edges.join(','), y.edges.join(',')));
  if (found.length <= MAX_LOOPS) return { items: found, total: found.length, truncated: guard };
  let total = 0;
  for (let i = 0; i < found.length;) {
    let j = i;
    while (j < found.length && found[j]!.layers === found[i]!.layers) j++;
    total = j;
    if (total > MAX_LOOPS) break;
    i = j;
  }
  return { items: found.slice(0, MAX_LOOPS), total, truncated: true };
}

/** The most rows the cycles_all and offshore_paths texts return (their `$path_cap`, relate_analytics.json): a result this size may be cut. */
export const PATH_CAP = 200000;

const strs = (v: unknown): string[] => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? v as string[] : []);

/**
 * loopsAnywhere from Relate's cycles_all rows `{nodes, edges}` (a loop seen from every company on it, each from the company back to itself):
 * each loop is turned to start at its smallest company id and kept once, then ordered and cut as the page does (finishLoops). A result that
 * reached PATH_CAP rows may be cut, so it is said truncated, never exact.
 */
export function loopsFromRows(rows: readonly { nodes?: unknown; edges?: unknown }[]): Loops {
  const seen = new Set<string>();
  const found: ChainItem[] = [];
  for (const r of rows) {
    const nodes = strs(r.nodes);
    const edges = strs(r.edges);
    if (edges.length === 0 || nodes.length !== edges.length + 1 || nodes[0] !== nodes[nodes.length - 1]) continue;
    const ring = nodes.slice(0, -1);
    let at = 0;
    for (let i = 1; i < ring.length; i++) if (cmp(ring[i]!, ring[at]!) < 0) at = i;
    const turnedNodes = [...ring.slice(at), ...ring.slice(0, at)];
    const turnedEdges = [...edges.slice(at), ...edges.slice(0, at)];
    const key = turnedEdges.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ top: turnedNodes[0]!, nodes: [...turnedNodes, turnedNodes[0]!], edges: turnedEdges, layers: turnedEdges.length, eff: null });
  }
  return finishLoops(found, rows.length >= PATH_CAP);
}

export interface OutsideRow { company: string; who: string; layers: number; nodes: string[]; edges: string[] }

const cmpList = (a: readonly string[], b: readonly string[]): number => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = cmp(a[i]!, b[i]!); if (c !== 0) return c; }
  return a.length - b.length;
};

/**
 * heldOutsideUk from Relate's offshore_paths rows `{entity, company, nodes, edges}` (every simple chain from an owner entity registered outside
 * the UK down to a company): each company keeps its nearest owner as the page picks it (fewest layers, then the lowest entity id, then the
 * lowest edge ids read from the entity); rows in the page's order (layers, company name, company id).
 */
export function outsideFromRows(index: GraphIndex, rows: readonly { entity?: unknown; company?: unknown; nodes?: unknown; edges?: unknown }[]): OutsideRow[] {
  const best = new Map<string, OutsideRow>();
  for (const r of rows) {
    const nodes = strs(r.nodes);
    const edges = strs(r.edges);
    if (typeof r.entity !== 'string' || typeof r.company !== 'string' || edges.length === 0 || nodes.length !== edges.length + 1) continue;
    const row: OutsideRow = { company: r.company, who: r.entity, layers: edges.length, nodes, edges };
    const cur = best.get(row.company);
    if (!cur || row.layers < cur.layers || (row.layers === cur.layers && (cmp(row.who, cur.who) < 0 || (row.who === cur.who && cmpList(row.edges, cur.edges) < 0)))) best.set(row.company, row);
  }
  const name = (id: string) => index.nodes.get(id)?.text ?? id;
  return [...best.values()].sort((a, b) => a.layers - b.layers || cmp(name(a.company), name(b.company)) || cmp(a.company, b.company));
}

/**
 * Each company with an owner registered outside the UK (walk.ts outsideUk), with its nearest one: the fewest layers, then the lowest entity id,
 * then the lowest edge ids read from the entity (a search down from the entity over its links in id order picks exactly that chain). Chains
 * are at most MAX_DEPTH links. Rows: layers, then company name, then company id.
 */
export function heldOutsideUk(index: GraphIndex, maxDepth: number = MAX_DEPTH): OutsideRow[] {
  const best = new Map<string, OutsideRow>();
  const entities = [...index.nodes.values()].filter((n) => outsideUk(n)).map((n) => n.id).sort(cmp);
  for (const entity of entities) {
    const from = new Map<string, { prev: string; edge: string }>();
    const seen = new Set<string>([entity]);
    let frontier = [entity];
    for (let layers = 1; layers <= maxDepth && frontier.length > 0; layers++) {
      const reached: string[] = [];
      for (const n of frontier) {
        for (const e of index.outControls.get(n) ?? []) {
          if (seen.has(e.dst) || !isCompany(index, e.dst)) continue;
          seen.add(e.dst);
          from.set(e.dst, { prev: n, edge: e.id });
          reached.push(e.dst);
          const cur = best.get(e.dst);
          if (cur && cur.layers <= layers) continue; // entities come in id order: an equal layer count keeps the lower id
          const nodes = [e.dst];
          const edges: string[] = [];
          for (let at = e.dst; at !== entity;) {
            const step = from.get(at)!;
            edges.push(step.edge);
            nodes.push(step.prev);
            at = step.prev;
          }
          best.set(e.dst, { company: e.dst, who: entity, layers, nodes: nodes.reverse(), edges: edges.reverse() });
        }
      }
      frontier = reached;
    }
  }
  const name = (id: string) => index.nodes.get(id)?.text ?? id;
  return [...best.values()].sort((a, b) => a.layers - b.layers || cmp(name(a.company), name(b.company)) || cmp(a.company, b.company));
}

/** The longest simple chain of owners above a company, in layers, up to `maxDepth` links (0 for a company nobody holds). Stops looking after MAX_CHAINS steps. */
export function deepestAbove(index: GraphIndex, id: string, maxDepth: number = MAX_DEPTH): number {
  let best = 0;
  let steps = 0;
  const stack = [id];
  const up = (at: string, n: number): void => {
    best = Math.max(best, n);
    if (n >= maxDepth) return;
    for (const e of index.inControls.get(at) ?? []) {
      if (++steps > MAX_CHAINS) return;
      if (stack.includes(e.src)) continue;
      stack.push(e.src);
      up(e.src, n + 1);
      stack.pop();
    }
  };
  up(id, 0);
  return best;
}

/** How many companies each list of suggestions offers, at most. The most a question takes is 10, so four lists of 10 always fill it. */
export const SUGGEST_LIST = 10;

/** The two lists a suggestion mix takes besides the loops and the outside owners: each company with a company holder and its layers above, and each company with a board right. */
export interface SuggestPicks { deepest: { id: string; n: number }[]; board: string[] }

/** The page's own picks: deepestAbove for every company with a company holder, and the companies with a link filed with the right to appoint directors. */
export function pagePicks(index: GraphIndex): SuggestPicks {
  const companies = [...index.nodes.values()].filter((n) => n.label === 'Company').map((n) => n.id);
  return {
    deepest: companies.filter((id) => (index.inControls.get(id) ?? []).some((e) => isCompany(index, e.src))).map((id) => ({ id, n: deepestAbove(index, id) })),
    board: companies.filter((id) => (index.inControls.get(id) ?? []).some((e) => hasBoardRight(e))),
  };
}

/** The order the four lists are taken in for each intent (indexes into deepest, loop, abroad, board): the intent's own list leads. `uk` puts the abroad list last. */
const LEAD: Readonly<Record<Intent, readonly number[]>> = { any: [0, 1, 2, 3], deep: [0, 1, 2, 3], loops: [1, 0, 2, 3], abroad: [2, 0, 1, 3], board: [3, 0, 1, 2], uk: [0, 1, 3, 2] };

export interface Suggestion { company: string; kind: 'deepest' | 'loop' | 'abroad' | 'board'; n: number; country: string }

/**
 * A fixed mix of companies worth opening first, the same every run (no randomness, no clock). Four lists, each at most SUGGEST_LIST long:
 * the longest chains of owners (2 layers or more; most layers first, then name, then id), a company on an ownership loop (loops in loopsAnywhere
 * order, the loop's first company), a company with an owner registered outside the UK (heldOutsideUk order), and a company with a link filed
 * with the right to appoint directors (by name, then id). The mix takes one from each list in that order, then the next of each, and a company
 * already taken is never taken twice (the next one of that list is taken in its place). The intent says which list leads (LEAD); the same intent
 * always gives the same ids.
 */
export function suggestCompanies(index: GraphIndex, loops: Loops, outside: readonly OutsideRow[], picks: SuggestPicks = pagePicks(index), intent: Intent = 'any'): Suggestion[] {
  const name = (id: string) => index.nodes.get(id)?.text ?? id;
  const byName = (a: string, b: string) => cmp(name(a), name(b)) || cmp(a, b);
  const deepest = picks.deepest
    .filter((x) => x.n >= 2)
    .sort((a, b) => b.n - a.n || byName(a.id, b.id))
    .slice(0, SUGGEST_LIST)
    .map((x): Suggestion => ({ company: x.id, kind: 'deepest', n: x.n, country: '' }));
  const loopFirst = new Map<string, number>(); // each company that starts a loop, with the layers of the first loop it starts, in loop order
  for (const i of loops.items) if (!loopFirst.has(i.top)) loopFirst.set(i.top, i.layers);
  const onLoop = [...loopFirst].slice(0, SUGGEST_LIST).map(([id, n]): Suggestion => ({ company: id, kind: 'loop', n, country: '' }));
  const abroad = outside.slice(0, SUGGEST_LIST).map((r): Suggestion => ({ company: r.company, kind: 'abroad', n: r.layers, country: entityCountry(index.nodes.get(r.who)!) ?? '' }));
  const board = [...picks.board]
    .sort(byName)
    .slice(0, SUGGEST_LIST)
    .map((id): Suggestion => ({ company: id, kind: 'board', n: 0, country: '' }));
  const all = [deepest, onLoop, abroad, board];
  const lists = LEAD[intent].map((i) => all[i]!);
  const at = lists.map(() => 0);
  const taken = new Set<string>();
  const mix: Suggestion[] = [];
  for (let more = true; more;) {
    more = false;
    lists.forEach((list, k) => {
      while (at[k]! < list.length && taken.has(list[at[k]!]!.company)) at[k]!++;
      const pick = list[at[k]!];
      if (pick === undefined) return;
      at[k]!++;
      taken.add(pick.company);
      mix.push(pick);
      more = true;
    });
  }
  return mix;
}

// ------------------------------------------------------------------------------------------------------------------ payloads

const refsOf = (nodes: string[], edges: string[]) => ({ nodes, edges });
const copyText = (q: { name: string; text: string; params: unknown }) => `// ${q.name}\n// params: ${JSON.stringify(q.params)}\n${q.text}`;

/** The fixed texts each question stands for (design sec 1 table), by name, and the parameters shown with them. */
function queriesOf(id: WholeId): { name: string; text: string; params: Record<string, number> }[] {
  switch (id) {
    case 'suggest_companies': // it comes from four walks: no one fixed text stands for it, so it shows no Cypher card, as a search shows none
    case 'top_officers': case 'find_anyone': case 'neighbours_of': case 'owner_view': case 'company_view': return []; // likewise: no fixed text stands for them yet, so no card claims a query
    case 'dataset_stats': return [{ name: 'counts', text: QUERIES.counts.text, params: {} }, { name: 'entity_countries', text: ENTITY_COUNTRIES, params: {} }];
    case 'top_owners': return [{ name: 'top_holders', text: TOP_HOLDERS, params: {} }];
    case 'loops_anywhere': return [{ name: 'cycles_all', text: QUERIES.cycles_all.text, params: QUERIES.cycles_all.params as Record<string, number> }];
    case 'held_outside_uk': return [{ name: 'offshore_paths', text: QUERIES.offshore_paths.text, params: QUERIES.offshore_paths.params as Record<string, number> }];
  }
}

/** The Cypher card: the fixed text(s), count 1 and no none_reason (the page ran no query), the scope sentence first in its shaping lines. */
function cypherCard(key: string, id: WholeId, scope: string): CypherBlock {
  const qs = queriesOf(id);
  return {
    kind: 'cypher_block', key, title: RESULT_TEXT.cypherTitle, refs: refsOf([], []), truncated: false,
    queries: qs.map((q) => ({ name: q.name, text: q.text, params: q.params, params_cut: [], origin: 'typed' as const, count: 1 })),
    shaping: [scope, W.shaping[id]!], copy_text: qs.map(copyText).join('\n\n'), none_reason: null,
  };
}

const zoom = (node: string): Action => ({ do: 'zoom', node });
const highlight = (nodes: string[], edges: string[]): Action => ({ do: 'highlight', nodes, edges });

function scopeOf(id: WholeId, total: number, truncated: boolean, links?: { control: number; officer: number }): string {
  switch (id) {
    case 'neighbours_of': return fill(W.scope.neighbours_of!, { control: links?.control ?? 0, officer: links?.officer ?? 0 });
    case 'loops_anywhere': return fill(truncated ? W.scope.loops_anywhere_cut! : total === 1 ? W.scope.loops_anywhere_one! : W.scope.loops_anywhere!, { total });
    case 'held_outside_uk': return fill(total === 1 ? W.scope.held_outside_uk_one! : W.scope.held_outside_uk!, { total });
    default: return W.scope[id]!; // dataset_stats, top_owners and suggest_companies have one fixed sentence
  }
}

const cardsOf = (id: WholeId, scope: string, key: string): Component[] => (queriesOf(id).length === 0 ? [] : [cypherCard(key, id, scope)]);

function emptyPayload(id: WholeId, scope: string, text: string = W.empty[id]!): UiPayload {
  return uiPayload(id, null, [
    { kind: 'notice', key: 'c0', title: RESULT_TEXT.noticeTitle, refs: refsOf([], []), truncated: false, level: 'info', code: 'no_rows', text },
    ...cardsOf(id, scope, 'c1'),
  ], { highlight: refsOf([], []), glow: [], focus: null });
}

/** The answer's tables (c0, c1 ...), then its Cypher card when a fixed text stands for it. */
function tablePayload(id: WholeId, scope: string, mains: Component | Component[], lit: { nodes: string[]; edges: string[] }): UiPayload {
  const list = Array.isArray(mains) ? mains : [mains];
  return uiPayload(id, null, [...list, ...cardsOf(id, scope, `c${list.length}`)], { highlight: refsOf(lit.nodes, lit.edges), glow: [], focus: null });
}

/** The most answers one engine keeps (a name or an id can be anything, so the memo is bounded). */
const KEPT_MAX = 500;
const column = (key: string, label: string, type: Table['columns'][number]['type']) => ({ key, label, type, sortable: false });

type Answer = { ui: UiPayload; total: number; scope: string; companyProfile?: CompanyProfile; linkBands?: Record<string, string[]> };

/** What one call spent on Relate: whether it ran any query, and the engine's own time of those queries added. Made fresh for every call. */
export interface Spend { ms: number; ran: boolean }

/**
 * Where the inputs of the answers come from. The shaping (tables, scope sentences, cuts, totals) is the same code whoever supplies them.
 * `by` is who did the work: the page's walkers say 'page' (no time); a source that ran queries in the tab adds each to the call's Spend,
 * and the result says relate_tab with that time only when `ran` is set. Nothing is kept between calls by a Relate source: a time is the time of its own call.
 */
export interface WholeSource {
  readonly by: RanBy;
  facts(s: Spend): Promise<{ facts: Fact[]; groups: CountryGroup[] }>;
  /** The most-holding owners, at least the top WHOLE_BOUNDS.top_owners.max, and how many owners there are. */
  holders(s: Spend): Promise<{ top: Holder[]; total: number }>;
  officers(s: Spend): Promise<{ top: Holder[]; total: number }>;
  loops(s: Spend): Promise<Loops>;
  outside(s: Spend): Promise<OutsideRow[]>;
  suggested(intent: Intent, s: Spend): Promise<Suggestion[]>;
  profile?(id: string, links: string[], s: Spend): Promise<CompanyProfile | null>;
  /** The nodes whose name matches, best first, no protected person (matchAnyone's order). */
  anyone(q: string, s: Spend): Promise<NodeChip[]>;
  neighbours(id: string, s: Spend): Promise<{ rows: Neighbour[]; control: number; officer: number } | null>;
  /** The control and officer links that leave (`out`: the id is the holder or officer) or enter (`in`) any of these nodes, from the nodes' own links. owner_view and company_view are shaped from these. */
  links(ids: readonly string[], dir: 'out' | 'in', s: Spend): Promise<NeighbourLink[]>;
}

const memo = <T>(make: () => T): (() => T) => { let v: { x: T } | null = null; return () => (v ??= { x: make() }).x; };

/** The page's own walkers over the graph, each walk done once per engine. */
export function pageSource(index: GraphIndex): WholeSource {
  const facts = memo(() => ({ facts: datasetFacts(index), groups: countryGroups(index) }));
  const holders = memo(() => holderCounts(index));
  const officers = memo(() => officerCounts(index));
  const loops = memo(() => loopsAnywhere(index));
  const outside = memo(() => heldOutsideUk(index));
  const picks = memo(() => pagePicks(index));
  const findable = memo(() => findableNodes(index));
  return {
    by: 'page',
    facts: async () => facts(),
    holders: async () => ({ top: holders(), total: holders().length }),
    officers: async () => ({ top: officers(), total: officers().length }),
    loops: async () => loops(),
    outside: async () => outside(),
    suggested: async (intent) => suggestCompanies(index, loops(), outside(), picks(), intent),
    anyone: async (q) => matchAnyone(findable(), q),
    neighbours: async (id) => neighboursOf(index, id),
    links: async (ids, dir) => ids.flatMap((id) => (index.incident.get(id) ?? [])
      .filter((e) => (dir === 'out' ? e.src : e.dst) === id)
      .map((e): NeighbourLink => ({ id: e.id, src: e.src, dst: e.dst, type: e.type, text: e.text }))),
  };
}

/** The args the question takes, with the default filled in, or the refusal. Never clamped: a null, a string or a number out of bounds is refused. */
export function resolveWholeArgs(id: WholeId, args: TemplateArgs):
  { ok: true; args: TemplateArgs; n: number; text: string; intent: Intent } | { ok: false; code: string; text: string } {
  const given = Object.keys(args).filter((k) => args[k] !== undefined);
  const b = id === 'dataset_stats' || id === 'company_view' ? null : WHOLE_BOUNDS[id];
  const textKey = id === 'find_anyone' || id === 'neighbours_of' || id === 'owner_view' || id === 'company_view' ? TEXT_KEY[id] : null;
  const intentKey = id === 'suggest_companies' ? 'intent' : null;
  if (given.some((k) => k !== b?.key && k !== textKey && k !== intentKey)) return { ok: false, code: 'bad_args', text: W.refused.setting! };
  const out: TemplateArgs = {};
  let text = '';
  if (textKey !== null) {
    const t = args[textKey];
    if (typeof t !== 'string' || t.trim() === '' || [...t].length > TEXT_MAX) return { ok: false, code: 'bad_args', text: fill(W.refused.text!, { max: TEXT_MAX }) };
    text = t;
    out[textKey] = t;
  }
  let n = 0;
  if (b) {
    const v = args[b.key] === undefined ? b.default : args[b.key];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < b.min || v > b.max) return { ok: false, code: 'bad_args', text: fill(W.refused.number!, { min: b.min, max: b.max }) };
    out[b.key] = v;
    n = v;
  }
  let intent: Intent = 'any';
  if (intentKey !== null && args.intent !== undefined) {
    const v = args.intent;
    if (typeof v !== 'string' || !(INTENTS as readonly string[]).includes(v)) return { ok: false, code: 'bad_args', text: W.refused.setting! };
    intent = v as Intent;
    out.intent = v;
  }
  return { ok: true, args: out, n, text, intent };
}

/** The refusal result of a question whose arguments are wrong: the page's own words, no query, no time. */
export const refusedWhole = (id: WholeId, args: TemplateArgs, code: string, text: string): WholeResult =>
  ({ template: id, args, ui: noticePayload(id, 'refused', code, text), ranBy: 'page', ms: null, total: 0, scope: '' });

/** The whole-graph answers over one graph, shaped from `source` (the page's walkers unless a Relate source is given). */
export function createWhole(index: GraphIndex, source: WholeSource = pageSource(index)): NonNullable<RelateEngine['whole']> {
  const chip = (id: string): NodeChip => index.nodes.get(id)!;
  const kept = new Map<string, WholeResult>();

  const statsAnswer = async (sp: Spend): Promise<Answer> => {
    const { facts, groups } = await source.facts(sp);
    const spellings = groups.reduce((a, g) => a + g.spellings.length, 0);
    const label = (key: Fact['key']) => (key === 'countries' ? fill(W.fact.countries!, { n: spellings }) : W.fact[key]!);
    const rows: TableRow[] = facts.map((f, i) => ({ key: `f${i}`, node: null, cells: { fact: label(f.key), value: f.value }, on_click: null, on_hover: null }));
    const t: Table = {
      kind: 'table', key: 'c0', title: W.title.dataset_stats!, refs: refsOf([], []), truncated: false, variant: 'facts',
      columns: [column('fact', COLUMNS.fact!, 'text'), column('value', COLUMNS.value!, 'int')], rows, sort: { key: 'fact', order: 'asc' }, total: rows.length,
    };
    // each country with the spellings entities state for it, as registered (Orbit): a second table, so a count can be checked against its names
    const countryRows: TableRow[] = groups.map((g, i) => ({
      key: `g${i}`, node: null, cells: { rank: i + 1, country: g.country, entities: g.entities, spellings: g.spellings.join(', ') }, on_click: null, on_hover: null,
    }));
    const countries: Table = {
      kind: 'table', key: 'c1', title: W.title.countries!, refs: refsOf([], []), truncated: false, variant: 'list',
      columns: [column('rank', RESULT_TEXT.col.rank, 'rank'), column('country', RESULT_TEXT.col.country, 'text'), column('entities', W.col.entities!, 'int'), column('spellings', W.col.spellings!, 'text')],
      rows: countryRows, sort: { key: 'rank', order: 'asc' }, total: countryRows.length,
    };
    const scope = scopeOf('dataset_stats', rows.length, false);
    return { ui: tablePayload('dataset_stats', scope, [t, countries], { nodes: [], edges: [] }), total: rows.length, scope };
  };

  const ownersAnswer = async (k: number, sp: Spend): Promise<Answer> => {
    const { top, total } = await source.holders(sp);
    const scope = scopeOf('top_owners', total, false);
    if (total === 0) return { ui: emptyPayload('top_owners', scope), total: 0, scope };
    const shown = top.slice(0, k);
    const rows: TableRow[] = shown.map((h, i) => ({
      key: `h${i}`, node: h.id, cells: { rank: i + 1, name: chip(h.id), held: h.held } as Record<string, Cell>, on_click: zoom(h.id), on_hover: highlight([h.id], []),
    }));
    const nodes = uniq(shown.map((h) => h.id));
    const t: Table = {
      kind: 'table', key: 'c0', title: W.title.top_owners!, refs: refsOf(nodes, []), truncated: total > shown.length, variant: 'ranked',
      columns: [column('rank', COLUMNS.rank!, 'rank'), column('name', COLUMNS.name!, 'node'), column('held', COLUMNS.held!, 'int')],
      rows, sort: { key: 'held', order: 'desc' }, total,
    };
    return { ui: tablePayload('top_owners', scope, t, { nodes, edges: [] }), total, scope };
  };

  const loopsAnswer = async (n: number, sp: Spend): Promise<Answer> => {
    const all = await source.loops(sp);
    const scope = scopeOf('loops_anywhere', all.total, all.truncated);
    if (all.total === 0) return { ui: emptyPayload('loops_anywhere', scope), total: 0, scope };
    const items = all.items.slice(0, n);
    const found: Found<ChainItem> = { items, rows: [], nodes: uniq(items.flatMap((i) => i.nodes)), edges: uniq(items.flatMap((i) => i.edges)), truncated: false };
    // the same table the loops template draws (rank, loop, layers), titled for the whole graph, with the full count and the cut said
    const main = { ...(resultComponent(templateById('loops')!, found, index) as Table), title: W.title.loops_anywhere!, total: all.total, truncated: all.total > items.length || all.truncated };
    return { ui: tablePayload('loops_anywhere', scope, main, { nodes: found.nodes, edges: found.edges }), total: all.total, scope };
  };

  const outsideAnswer = async (n: number, sp: Spend): Promise<Answer> => {
    const all = await source.outside(sp);
    const scope = scopeOf('held_outside_uk', all.length, false);
    if (all.length === 0) return { ui: emptyPayload('held_outside_uk', scope), total: 0, scope };
    const shown = all.slice(0, n);
    const rows: TableRow[] = shown.map((r, i) => ({
      key: `u${i}`, node: r.company,
      cells: { rank: i + 1, company: chip(r.company), who: chip(r.who), country: entityCountry(chip(r.who)) ?? '', layers: r.layers },
      on_click: zoom(r.company), on_hover: highlight(r.nodes, r.edges),
    }));
    const nodes = uniq(shown.flatMap((r) => r.nodes));
    const edges = uniq(shown.flatMap((r) => r.edges));
    const col = RESULT_TEXT.col;
    const t: Table = {
      kind: 'table', key: 'c0', title: W.title.held_outside_uk!, refs: refsOf(nodes, edges), truncated: all.length > shown.length, variant: 'list',
      columns: [column('rank', col.rank, 'rank'), column('company', col.company, 'node'), column('who', col.who, 'node'), column('country', col.country, 'text'), column('layers', col.layers, 'int')],
      rows, sort: { key: 'rank', order: 'asc' }, total: all.length,
    };
    return { ui: tablePayload('held_outside_uk', scope, t, { nodes, edges }), total: all.length, scope };
  };

  const suggestAnswer = async (k: number, intent: Intent, sp: Spend): Promise<Answer> => {
    const all = await source.suggested(intent, sp);
    const scope = scopeOf('suggest_companies', all.length, false);
    if (all.length === 0) return { ui: emptyPayload('suggest_companies', scope), total: 0, scope };
    const shown = all.slice(0, k);
    const stop = (x: string) => (/[.!?]$/.test(x) ? x : `${x}.`); // the control sentence has no full stop of its own
    const reasonOf = (s: Suggestion): string =>
      s.kind === 'deepest' ? fill(W.reason.deepest!, { n: s.n }) : s.kind === 'loop' ? (s.n === 1 ? W.reason.loop_one! : fill(W.reason.loop!, { n: s.n }))
        : s.kind === 'abroad' ? fill(W.reason.abroad!, { country: s.country }) : stop(controlSentence(index, s.company)!);
    const rows: TableRow[] = shown.map((s, i) => ({
      key: `s${i}`, node: s.company, cells: { rank: i + 1, company: chip(s.company), reason: reasonOf(s) }, on_click: zoom(s.company), on_hover: highlight([s.company], []),
    }));
    const nodes = uniq(shown.map((s) => s.company));
    const t: Table = {
      kind: 'table', key: 'c0', title: W.title.suggest_companies!, refs: refsOf(nodes, []), truncated: all.length > shown.length, variant: 'list',
      columns: [column('rank', RESULT_TEXT.col.rank, 'rank'), column('company', RESULT_TEXT.col.company, 'node'), column('reason', W.col.reason!, 'text')],
      rows, sort: { key: 'rank', order: 'asc' }, total: all.length,
    };
    return { ui: tablePayload('suggest_companies', scope, t, { nodes, edges: [] }), total: all.length, scope };
  };

  const officersAnswer = async (k: number, sp: Spend): Promise<Answer> => {
    const { top, total } = await source.officers(sp);
    const scope = scopeOf('top_officers', total, false);
    if (total === 0) return { ui: emptyPayload('top_officers', scope), total: 0, scope };
    const shown = top.slice(0, k);
    const rows: TableRow[] = shown.map((h, i) => ({
      key: `o${i}`, node: h.id, cells: { rank: i + 1, name: chip(h.id), officer_of: h.held } as Record<string, Cell>, on_click: zoom(h.id), on_hover: highlight([h.id], []),
    }));
    const nodes = uniq(shown.map((h) => h.id));
    const t: Table = {
      kind: 'table', key: 'c0', title: W.title.top_officers!, refs: refsOf(nodes, []), truncated: total > shown.length, variant: 'ranked',
      columns: [column('rank', COLUMNS.rank!, 'rank'), column('name', COLUMNS.name!, 'node'), column('officer_of', COLUMNS.officer_of!, 'int')],
      rows, sort: { key: 'officer_of', order: 'desc' }, total,
    };
    return { ui: tablePayload('top_officers', scope, t, { nodes, edges: [] }), total, scope };
  };

  const anyoneAnswer = async (q: string, k: number, sp: Spend): Promise<Answer> => {
    // the placeholder is not a name: no search, no hits, one plain answer (the same whoever would have run it)
    if (isUnnamedText(q)) {
      const none = scopeOf('find_anyone', 0, false);
      return { ui: emptyPayload('find_anyone', none, W.empty.find_anyone_unnamed!), total: 0, scope: none };
    }
    const all = await source.anyone(q, sp);
    const scope = scopeOf('find_anyone', all.length, false);
    if (all.length === 0) return { ui: emptyPayload('find_anyone', scope), total: 0, scope };
    const shown = all.slice(0, k);
    const rows: TableRow[] = shown.map((n, i) => ({
      key: `a${i}`, node: n.id, cells: { rank: i + 1, name: n, kind: n.label } as Record<string, Cell>, on_click: zoom(n.id), on_hover: highlight([n.id], []),
    }));
    const t: Table = {
      kind: 'table', key: 'c0', title: W.title.find_anyone!, refs: refsOf(uniq(shown.map((n) => n.id)), []), truncated: all.length > shown.length, variant: 'list',
      columns: [column('rank', COLUMNS.rank!, 'rank'), column('name', COLUMNS.name!, 'node'), column('kind', W.col.kind!, 'text')],
      rows, sort: { key: 'rank', order: 'asc' }, total: all.length,
    };
    return { ui: tablePayload('find_anyone', scope, t, { nodes: [], edges: [] }), total: all.length, scope };
  };

  const neighboursAnswer = async (id: string, k: number, sp: Spend): Promise<Answer | null> => {
    const found = await source.neighbours(id, sp);
    if (found === null) return null;
    const scope = scopeOf('neighbours_of', found.rows.length, false, found);
    if (found.rows.length === 0) return { ui: emptyPayload('neighbours_of', scope), total: 0, scope };
    const shown = found.rows.slice(0, k);
    const rows: TableRow[] = shown.map((n, i) => ({
      key: `n${i}`, node: n.id,
      cells: { rank: i + 1, name: chip(n.id), link: W.link[n.relation]!, share: n.relation === 'holds' || n.relation === 'held_by' ? (n.band ?? RESULT_TEXT.noShare) : '' } as Record<string, Cell>,
      on_click: zoom(n.id), on_hover: highlight([n.id], []),
    }));
    const nodes = uniq(shown.map((n) => n.id));
    const t: Table = {
      kind: 'table', key: 'c0', title: W.title.neighbours_of!, refs: refsOf(nodes, []), truncated: found.rows.length > shown.length, variant: 'list',
      columns: [column('rank', COLUMNS.rank!, 'rank'), column('name', COLUMNS.name!, 'node'), column('link', W.col.link!, 'text'), column('share', W.col.share!, 'text')],
      rows, sort: { key: 'rank', order: 'asc' }, total: found.rows.length,
    };
    return { ui: tablePayload('neighbours_of', scope, t, { nodes: [], edges: [] }), total: found.rows.length, scope };
  };

  // owner_view and company_view (AI-BRAIN B3a): one table whose every row says, in the words of neighbours_of, how its node stands to the one asked
  // about. The rows are shaped from the links `source.links` gives (the page's edges, or Relate's nbr_typed_out and nbr_typed_in), so both give one answer.
  const viewRow = (key: string, cells: Record<string, Cell>, lit: { nodes: string[]; edges: string[] }, node: string | null): TableRow =>
    ({ key, node, cells, on_click: node === null ? null : zoom(node), on_hover: lit.nodes.length === 0 ? null : highlight(lit.nodes, lit.edges) });
  const stakeOf = (l: NeighbourLink) => index.edges.get(l.id)?.lo ?? 0;
  /** One link per id, both ends on the graph, no link of a node to itself, and only the two link types. */
  const usable = (links: readonly NeighbourLink[]): NeighbourLink[] => [...new Map(links.map((l) => [l.id, l] as const)).values()]
    .filter((l) => (l.type === 'CONTROLS' || l.type === 'OFFICER_OF') && l.src !== l.dst && index.nodes.has(l.src) && index.nodes.has(l.dst));
  const nm = (n: string) => index.nodes.get(n)?.text ?? n;
  /** By stake (largest first), then name, then ids: the same order whoever read the links. */
  const byStake = (end: 'src' | 'dst') => (a: NeighbourLink, b: NeighbourLink) =>
    stakeOf(b) - stakeOf(a) || (index.edges.get(b.id)?.hi ?? 0) - (index.edges.get(a.id)?.hi ?? 0) || cmp(nm(a[end]), nm(b[end])) || cmp(a[end], b[end]) || cmp(a.id, b.id);
  const byName = (end: 'src' | 'dst') => (a: NeighbourLink, b: NeighbourLink) => cmp(nm(a[end]), nm(b[end])) || cmp(a[end], b[end]) || cmp(a.id, b.id);
  const viewTable = (id: WholeId, rows: TableRow[], total: number, cut: boolean, columns: Table['columns']): Table => ({
    kind: 'table', key: 'c0', title: W.title[id]!, truncated: cut,
    refs: refsOf(uniq(rows.flatMap((r) => (r.on_hover && r.on_hover.do === 'highlight' ? r.on_hover.nodes as string[] : []))), uniq(rows.flatMap((r) => (r.on_hover && r.on_hover.do === 'highlight' ? r.on_hover.edges as string[] : [])))),
    variant: 'list', columns, rows, sort: { key: 'rank', order: 'asc' }, total,
  });
  const viewColumns = (extra: Table['columns']): Table['columns'] => [
    column('rank', COLUMNS.rank!, 'rank'), column('name', COLUMNS.name!, 'node'), column('link', W.col.link!, 'text'), ...extra,
  ];

  const ownerAnswer = async (id: string, k: number, sp: Spend): Promise<Answer | null> => {
    if (!index.nodes.has(id)) return null;
    const mine = usable(await source.links([id], 'out', sp));
    const holders = usable(await source.links([id], 'in', sp)).filter((l) => l.type === 'CONTROLS');
    const holds = mine.filter((l) => l.type === 'CONTROLS').sort(byStake('dst'));
    const offices = mine.filter((l) => l.type === 'OFFICER_OF').sort(byName('dst'));
    const heldBy = holders.sort(byStake('src'));
    const companies = uniq(mine.map((l) => l.dst));
    const ownSet = new Set([id, ...companies]);
    const alongside = companies.length === 0 ? [] : usable(await source.links(companies, 'in', sp));
    const shared = new Map<string, Set<string>>();
    for (const l of alongside) if (!ownSet.has(l.src)) (shared.get(l.src) ?? shared.set(l.src, new Set()).get(l.src)!).add(l.dst);
    const sharers = [...shared].map(([who, set]) => ({ who, n: set.size })).sort((a, b) => b.n - a.n || cmp(nm(a.who), nm(b.who)) || cmp(a.who, b.who));
    const total = holds.length + offices.length;
    const scope = W.scope.owner_view!;
    if (total + heldBy.length === 0) return { ui: emptyPayload('owner_view', scope), total: 0, scope };
    // CONTROL-1087: who holds each company it lists. The control links into the first k companies of the table (holdings, then offices), not its own, company by company, the larger stake first.
    const inOrder = (links: readonly NeighbourLink[]): string[] => [...new Set(links.map((l) => l.dst))];
    const shownCompanies = inOrder([...holds.slice(0, k), ...offices.slice(0, k)]);
    const listedCompanies = shownCompanies.slice(0, k);
    const intoThem = alongside.filter((l) => l.type === 'CONTROLS' && l.src !== id);
    const controllers = listedCompanies.flatMap((company) => intoThem.filter((l) => l.dst === company).sort(byStake('src')));
    const rows: TableRow[] = [];
    const add = (cells: Record<string, Cell>, lit: { nodes: string[]; edges: string[] }, node: string) => rows.push(viewRow(`v${rows.length}`, { rank: rows.length + 1, ...cells }, lit, node));
    for (const l of holds.slice(0, k)) add({ name: chip(l.dst), link: W.link.held_by!, share: l.text ?? RESULT_TEXT.noShare }, { nodes: [id, l.dst], edges: [l.id] }, l.dst);
    for (const l of offices.slice(0, k)) add({ name: chip(l.dst), link: W.link.has_officer! }, { nodes: [id, l.dst], edges: [l.id] }, l.dst);
    for (const l of heldBy.slice(0, k)) add({ name: chip(l.src), link: W.link.holds!, share: l.text ?? RESULT_TEXT.noShare }, { nodes: [id, l.src], edges: [l.id] }, l.src);
    for (const x of sharers.slice(0, k)) add({ name: chip(x.who), link: W.view.shares, shared: x.n }, { nodes: [x.who], edges: [] }, x.who);
    for (const l of controllers) add({ name: chip(l.src), link: W.link.holds_theirs!, company: chip(l.dst) }, { nodes: [l.src, l.dst], edges: [l.id] }, l.src);
    const cut = [holds, offices, heldBy, sharers].some((l) => l.length > k) || shownCompanies.length > k;
    const listed = holds.length + offices.length + heldBy.length + sharers.length + controllers.length;
    const extra = [column('share', W.col.share!, 'text'), column('shared', W.col.shared!, 'int'), column('company', W.col.company!, 'node')].filter((c) => rows.some((r) => c.key in r.cells));
    const t = viewTable('owner_view', rows, listed, cut, viewColumns(extra));
    // what Relate files on each of those links, for the words of the card (the page graph keeps no shares-or-votes split, so the page walkers say none)
    const linkBands = Object.fromEntries(controllers.flatMap((l) => (l.bands && l.bands.length > 0 ? [[l.id, [...l.bands]]] : [])));
    return { ui: tablePayload('owner_view', scope, t, t.refs), total, scope, ...(Object.keys(linkBands).length > 0 ? { linkBands } : {}) };
  };

  const companyAnswer = async (id: string, sp: Spend): Promise<Answer | null> => {
    if (!index.nodes.has(id)) return null;
    const into = usable(await source.links([id], 'in', sp));
    const holders = into.filter((l) => l.type === 'CONTROLS').sort(byStake('src'));
    const officers = into.filter((l) => l.type === 'OFFICER_OF').sort(byName('src'));
    const holderIds = new Set(holders.map((l) => l.src));
    const outgoing = usable(await source.links([id, ...holderIds], 'out', sp)).filter((l) => l.type === 'CONTROLS');
    const holdings = outgoing.filter((l) => l.src === id).sort(byStake('dst'));
    const sisters = outgoing.filter((l) => holderIds.has(l.src) && l.dst !== id && index.nodes.get(l.dst)?.label === 'Company')
      .sort((a, b) => cmp(nm(a.src), nm(b.src)) || cmp(a.src, b.src) || stakeOf(b) - stakeOf(a) || cmp(nm(a.dst), nm(b.dst)) || cmp(a.dst, b.dst) || cmp(a.id, b.id));
    const total = holders.length + holdings.length + sisters.length + officers.length;
    const scope = W.scope.company_view!;
    const linkIds = [holders, holdings, sisters].flatMap((links) => links.slice(0, COMPANY_VIEW_ROWS).map((link) => link.id));
    const profile = await source.profile?.(id, uniq(linkIds), sp);
    const details = profile ? { companyProfile: profile } : {};
    if (total === 0) return { ui: emptyPayload('company_view', scope), total: 0, scope, ...details };
    const rows: TableRow[] = [];
    const add = (cells: Record<string, Cell>, lit: { nodes: string[]; edges: string[] }, node: string | null) => rows.push(viewRow(`v${rows.length}`, { rank: rows.length + 1, ...cells }, lit, node));
    const none = (link: string) => add({ name: W.view.none, link }, { nodes: [], edges: [] }, null);
    if (holders.length === 0) none(W.link.holds!);
    for (const l of holders.slice(0, COMPANY_VIEW_ROWS)) add({ name: chip(l.src), link: W.link.holds!, share: l.text ?? RESULT_TEXT.noShare }, { nodes: [id, l.src], edges: [l.id] }, l.src);
    if (officers.length === 0) none(W.link.officer_of!);
    for (const l of officers.slice(0, COMPANY_VIEW_ROWS)) {
      const details = index.edges.get(l.id);
      add({
        name: chip(l.src), link: W.link.officer_of!,
        ...(details?.role ? { role: details.role.replaceAll('-', ' ') } : {}),
        ...(details?.appointed_on ? { appointed: details.appointed_on } : {}),
      }, { nodes: [id, l.src], edges: [l.id] }, l.src);
    }
    for (const l of holdings.slice(0, COMPANY_VIEW_ROWS)) add({ name: chip(l.dst), link: W.link.held_by!, share: l.text ?? RESULT_TEXT.noShare }, { nodes: [id, l.dst], edges: [l.id] }, l.dst);
    if (sisters.length === 0) none(W.view.sister);
    for (const l of sisters.slice(0, COMPANY_VIEW_ROWS)) add({ name: chip(l.dst), link: W.view.sister, via: chip(l.src), share: l.text ?? RESULT_TEXT.noShare }, { nodes: [l.src, l.dst], edges: [l.id] }, l.dst);
    const cut = [holders, holdings, sisters, officers].some((l) => l.length > COMPANY_VIEW_ROWS);
    const extra = [
      column('via', W.col.via!, 'node'), column('share', W.col.share!, 'text'),
      column('role', W.col.role!, 'text'), column('appointed', W.col.appointed!, 'text'),
    ].filter((c) => rows.some((r) => c.key in r.cells));
    const t = viewTable('company_view', rows, total, cut, viewColumns(extra));
    return { ui: tablePayload('company_view', scope, t, t.refs), total, scope, ...details };
  };

  return async (id: WholeId, args: TemplateArgs): Promise<WholeResult> => {
    if (!(WHOLE_IDS as readonly string[]).includes(id)) throw new Error(`no whole-graph question ${id}`);
    const r = resolveWholeArgs(id, args);
    if (!r.ok) return refusedWhole(id, args, r.code, r.text);
    const key = `${id}|${JSON.stringify(r.args)}`;
    const hit = source.by === 'page' ? kept.get(key) : undefined;
    if (hit) return hit;
    const sp: Spend = { ms: 0, ran: false };
    const a = id === 'dataset_stats' ? await statsAnswer(sp) : id === 'top_owners' ? await ownersAnswer(r.n, sp) : id === 'loops_anywhere' ? await loopsAnswer(r.n, sp)
      : id === 'held_outside_uk' ? await outsideAnswer(r.n, sp) : id === 'suggest_companies' ? await suggestAnswer(r.n, r.intent, sp) : id === 'top_officers' ? await officersAnswer(r.n, sp)
        : id === 'find_anyone' ? await anyoneAnswer(r.text, r.n, sp) : id === 'neighbours_of' ? await neighboursAnswer(r.text, r.n, sp)
          : id === 'owner_view' ? await ownerAnswer(r.text, r.n, sp) : await companyAnswer(r.text, sp);
    if (a === null) return { template: id, args: r.args, ui: noticePayload(id, 'refused', 'not_found', W.refused.not_found!), ranBy: 'page', ms: null, total: 0, scope: '' };
    // who ran it: Relate in the tab only when this call really ran queries there, and then the engine time of those queries; else the page, no time
    const out: WholeResult = { template: id, args: r.args, ranBy: sp.ran ? source.by : 'page', ms: sp.ran ? sp.ms : null, ...a };
    if (source.by === 'page' && kept.size < KEPT_MAX) kept.set(key, out);
    return out;
  };
}
