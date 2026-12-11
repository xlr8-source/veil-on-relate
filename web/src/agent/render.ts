// A tool result as the model reads it (the J1 sec 5 grammar): `<untrusted_data tool="NAME">\n{canonical JSON}\n</untrusted_data>`.
// The JSON is {ok, error, truncated, trimmed, items}; an item is one chain or one table row: nodes [[id, label, name]], links (one record per
// link, below), layers, and for a table row its cells by column (a node cell is its name, a band its text). Inside the JSON every <, > and & and
// every bidi or line-separator mark is written as a \uXXXX escape, so no graph string can close the tag or turn the text around.
// The JSON is cut at RENDER_MAX_JSON characters on an item boundary, with trimmed true. A person appears only as the page graph names them
// (never their sub text), and the shown query is never sent: the model gets rows, not Cypher.
// AI-T2 (order O-2): a table row's chain is named whole from the run's `named` (the page graph's name for every node and link the result
// lights), so an owners row reads from the owner down to the company, every node by name and every link with its filed band.
// AI-T2d (review M1): every link is [id, band, holder], holder the id of the node that holds it (the link's src). path_between, cycles_of
// and group_of walk links either way, so the node order is no ownership claim: the model reads who holds whom from holder only.
// AI-T2f (Orbit ruling [1]): an id beside a band was still read backwards live (Lark Retail / Yew Park; Amara H. joined to a company
// five links down). Every link is now one explicit record {id, holder_id, holder_name, held_id, held_name, band}, both ends as the graph
// files them (src holds dst), and `says` states it in the one fixed form "<holder_name> holds <band> of <held_name>": the model copies it.
// AI-T2h (Orbit (a)): live, Haiku still read Eddy Park Health Ltd as having no single controller, though Thistle Labs Ltd holds a
// majority link into it (25 to 50 percent plus the right to appoint directors). An owners_of result now carries `control`, the engine's one
// fixed sentence for the company ("<holder> holds control of <company> through <basis>", or "No single person or company holds control on
// the register"): the model copies it and never works control out itself.
// AI-REACH S2 (Orbit #406 b): every result also says which links it read (links_read: "control links only", "officer links only" or
// "control and officer links"), so no answer can claim there is nothing else linked beyond what was read. A whole-graph result adds `total`
// (the full count before k or n cut the rows; never for dataset_stats, whose rows are facts, not a count of the graph) and `scope` (the one
// fixed sentence that says what was counted). A name search that found nothing adds `did_you_mean`, up to 5 [id, kind, name].
// AI-REACH S2 fix1: a result cut at RENDER_MAX_JSON also carries `cut`, one sentence with the real numbers ("Only 79 of the 100 rows ...").
import type { BandValue, Cell, ChainCard, EdgeChip, NodeChip, Table } from '../contracts/ui';
import type { RelateResult } from '../relate/engine';
import uiText from '../../../contracts/ui_text.json';
import { TIER2_CUT } from '../relate/tier2Words';
import { canonical } from './canonical';
import { CHAT } from './contract';
import type { Rows } from './rows';
import type { Named, ToolRun } from './tools';

export const RENDER_MAX_JSON = 8000;

type NodeT = [string, string | null, string | null];
/**
 * One link as the model reads it: who holds it and what is held through it, each by id and by the page graph's name, the filed band, and
 * the one fixed sentence. A link whose ends the result does not know carries null ends and no sentence (no direction is ever guessed).
 */
export interface LinkT {
  bands?: string[];
  id: string; holder_id: string | null; holder_name: string | null; held_id: string | null; held_name: string | null; band: string | null; says: string | null;
}
interface Item { nodes: NodeT[]; links: LinkT[]; layers: number; row?: Record<string, string | number> }
type EdgeKnown = Pick<EdgeChip, 'id' | 'text' | 'type'> & { src: string | null; dst: string | null };

const BANDS = (uiText as unknown as { bands: Record<string, string> }).bands;
const TOOL_NAMES = new Set(CHAT.tools.map((t) => t.name));
const READ = (uiText as unknown as { agent: { whole: { read: Record<'control' | 'both' | 'officers' | 'group', string> } } }).agent.whole.read;
/** The whole-graph tools whose rows are read by their node cells alone (nodeCellItems). loops_anywhere keeps its chain and link records, as cycles_of. */
const NODE_CELL_TOOLS: ReadonlySet<string> = new Set(['top_owners', 'held_outside_uk', 'suggest_companies', 'top_officers', 'find_anyone', 'neighbours_of', 'owner_view', 'breakdown']);
/** Which links each tool reads. A search (find_anyone) reads no link, so it has no entry; neither has recall_previous, whose rows are the earlier answer's own. group_of reads control links but a company only shows up through other companies (Alder Bridge). */
export const LINKS_READ: Readonly<Record<string, string>> = Object.freeze({
  owners_of: READ.control, path_between: READ.control, cycles_of: READ.control, outside_uk: READ.control, group_of: READ.group,
  top_owners: READ.control, loops_anywhere: READ.control, held_outside_uk: READ.control, suggest_companies: READ.control,
  neighbours_of: READ.both, dataset_stats: READ.both, top_officers: READ.officers, owner_view: READ.both, company_view: READ.both, insight_flags: READ.both,
});
const PREFIX_LABEL: Record<string, string> = { c: 'Company', p: 'Person', e: 'Entity' };
const UNSAFE = /[<>&\u2028\u2029\p{Bidi_Control}]/gu;  // Bidi_Control: U+061C, U+200E-200F, U+202A-202E, U+2066-2069 (S2 fix SHOULD-3)

const isChip = (c: Cell): c is NodeChip => typeof c === 'object' && c !== null && 'id' in c && 'label' in c;
const isBand = (c: Cell): c is BandValue => typeof c === 'object' && c !== null && 'lo' in c && 'hi' in c;

function itemsOfResult(r: RelateResult, named: Named | undefined, byNodeCells: boolean): { items: Item[]; truncated: boolean } {
  const nodes = new Map<string, Pick<NodeChip, 'id' | 'label' | 'text'>>();
  const edges = new Map<string, EdgeKnown>();
  for (const [id, label, text] of named?.nodes ?? []) nodes.set(id, { id, label: label as NodeChip['label'], text });
  for (const [id, text, src, dst, type] of named?.edges ?? []) edges.set(id, { id, text, src, dst, type });
  const comps = r.ui.components;
  for (const c of comps) {
    if (c.kind === 'chain_card') for (const h of c.hops) { nodes.set(h.node.id, h.node); if (h.edge) edges.set(h.edge.id, h.edge); }
    if (c.kind === 'table') for (const row of c.rows) for (const cell of Object.values(row.cells)) if (isChip(cell)) nodes.set(cell.id, cell);
  }
  const node = (id: string): NodeT => {
    const n = nodes.get(id);
    return n ? [n.id, n.label, n.text] : [id, PREFIX_LABEL[id.split(':')[0]!] ?? null, null];
  };
  const link = (id: string): LinkT => {
    const row = linkOf(id, edges.get(id), (n) => nodes.get(n)?.text ?? null);
    const bands = r.companyProfile?.stakes[id];
    return bands ? { ...row, bands } : row;
  };
  const items: Item[] = [];
  for (const c of comps) {
    if (c.kind === 'chain_card') items.push(chainItem(c, link));
    if (c.kind === 'table') items.push(...(byNodeCells ? nodeCellItems(c, node) : tableItems(c, node, link)));
  }
  return { items, truncated: comps.some((c) => c.truncated) };
}

/** The record of one link: both ends from the graph's own src and dst (never the node order), named, and its one fixed sentence. */
function linkOf(id: string, e: EdgeKnown | undefined, nameOf: (id: string) => string | null): LinkT {
  const band = e?.text ?? null;
  const [holder, held] = [e?.src ?? null, e?.dst ?? null];
  const [holderName, heldName] = [holder && (nameOf(holder) ?? holder), held && (nameOf(held) ?? held)];
  let says: string | null = null;
  if (holderName && heldName) {
    if (e?.type === 'OFFICER_OF') says = `${holderName} is an officer of ${heldName}`;
    if (e?.type === 'CONTROLS') says = `${holderName} holds ${band ?? BANDS.other} of ${heldName}`;
  }
  return { id, holder_id: holder, holder_name: holderName, held_id: held, held_name: heldName, band, says };
}

function chainItem(c: ChainCard, link: (id: string) => LinkT): Item {
  return {
    nodes: c.hops.map((h): NodeT => [h.node.id, h.node.label, h.node.text]),
    links: c.hops.flatMap((h): LinkT[] => (h.edge ? [link(h.edge.id)] : [])),
    layers: c.layers,
  };
}

function tableItems(t: Table, node: (id: string) => NodeT, link: (id: string) => LinkT): Item[] {
  return t.rows.map((row) => {
    const hover = row.on_hover && row.on_hover.do === 'highlight' ? row.on_hover : null;
    const ids = (hover?.nodes ?? []) as string[];
    const eids = (hover?.edges ?? []) as string[];
    const cells: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(row.cells)) {
      // the worked-out range (AI-T2d, the owners table's bar) never reaches the model: answers drop the multiplied-through figure (Orbit)
      if (k === 'rank' || k === 'layers' || k === 'through') continue;
      cells[k] = isChip(v) ? v.text : isBand(v) ? v.text : (v as string | number);
    }
    const layers = typeof row.cells.layers === 'number' ? row.cells.layers : eids.length;
    return { nodes: ids.map(node), links: eids.map(link), layers, row: cells };
  });
}

/**
 * A whole-graph table row as the model reads it (design sec 1): the row's own node cells, each named once, in column order; the other cells by
 * column; no link records and no chain. top_owners and the like stay near 80 characters a row, so 100 rows come close to the 8,000 cut.
 */
function nodeCellItems(t: Table, node: (id: string) => NodeT): Item[] {
  return t.rows.map((row) => {
    const cells: Record<string, string | number> = {};
    const nodes: NodeT[] = [];
    for (const [k, v] of Object.entries(row.cells)) {
      if (isChip(v)) nodes.push(node(v.id));
      else if (k !== 'rank' && k !== 'layers' && k !== 'through') cells[k] = isBand(v) ? v.text : (v as string | number);
    }
    return { nodes, links: [], layers: typeof row.cells.layers === 'number' ? row.cells.layers : 0, row: cells };
  });
}

const escapeJson = (json: string): string => json.replace(UNSAFE, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** The text of one tool_result for the model. Never longer than RENDER_MAX_JSON plus the tag (at most 8,192 characters). */
export function renderForModel(r: ToolRun, table?: Rows): string {
  const name = TOOL_NAMES.has(r.name) ? r.name : 'unknown';
  let items: Item[] = [];
  let truncated = false;
  if (r.ok && r.result) ({ items, truncated } = itemsOfResult(r.result, r.named, NODE_CELL_TOOLS.has(name)));
  // AI-T2h: an owners_of result carries the engine's one fixed control sentence, whatever rows fit; no other result has the key
  const control = r.ok && typeof r.control === 'string' ? { control: r.control } : {};
  // AI-REACH S2: which links were read, the whole-graph count and scope, and the near names of a search that found nothing
  const read = r.ok && Object.hasOwn(LINKS_READ, name) ? { links_read: LINKS_READ[name] } : {};
  const count = r.ok && name !== 'dataset_stats' && typeof r.total === 'number' ? { total: r.total } : {};
  const scope = r.ok && typeof r.scope === 'string' ? { scope: r.scope } : {};
  const near = r.ok && items.length === 0 && r.suggest && r.suggest.length > 0 ? { did_you_mean: r.suggest.slice(0, 5) } : {};
  // AI-REACH S2 fix1 (review SHOULD-3): a cut result says so in words, from the real numbers, so the model never reads a short list as the whole
  const cutWords = (n: number, trimmed: boolean) => (trimmed ? { cut: `Only ${n} of the ${items.length} rows this question returned are in this text; the rest were left out. Do not say this is all of them.` } : {});
  // tier 2: a read Relate cut at 200 rows says so in its own sentence (the same one the page shows)
  const cutRows = r.ok && name === 'read_cypher' && truncated ? { cut_rows: TIER2_CUT } : {};
  const view = table ? { view: { id: table.id, count: table.rows.length, columns: table.columns.filter((c) => c.key !== 'through').map((c) => c.key) } } : {};
  // OWNER-1039 chart: whether a bar may be a share of one whole (breakdown.ts ChartInfo.whole), said once, so the model never asks for shares a result cannot give
  const shares = table?.chart ? { shares: table.chart.whole === null ? 'Shares allowed: no, one company can count in two groups.' : `Shares allowed: yes, of ${table.chart.whole.toLocaleString('en-GB')} companies.` } : {};
  const profile = r.result?.companyProfile;
  const facts = profile ? {
    status: profile.status, incorporated: profile.incorporated, accounts: profile.accounts,
    sic: profile.sic, activity: profile.activity, address_shared: profile.address_shared,
  } : undefined;
  const context = {
    ...(facts ? { profile: facts } : {}),
    ...(r.subjects ? { subjects: r.subjects } : {}),
    ...(r.contextOfficers ? { context_officers: r.contextOfficers } : {}),
  };
  const doc = (n: number, trimmed: boolean) => escapeJson(canonical({ ok: r.ok, error: r.error, truncated, trimmed, items: items.slice(0, n), ...control, ...read, ...count, ...scope, ...near, ...view, ...shares, ...context, ...cutRows, ...cutWords(n, trimmed) }));
  let json = doc(items.length, false);
  if (json.length > RENDER_MAX_JSON) {
    let lo = 0;                                  // the longest prefix that fits: the length only grows with n
    let hi = items.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (doc(mid, true).length <= RENDER_MAX_JSON) lo = mid; else hi = mid - 1;
    }
    json = doc(lo, true);
  }
  return `<untrusted_data tool="${name}">\n${json}\n</untrusted_data>`;
}
