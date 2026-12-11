// Every tool result as one typed table (AI-BRAIN-DESIGN sec 2.2). The binder and the default view read only this, so a name or a figure on screen is
// always a cell of a result of this question. A node cell is {id, label, name}: the name is the page graph's own for that id (the engine's chips, which
// runTool kept in `named`), never a string a query made up. The Cypher rows layer (relate/cypherRows.ts) has already reduced whole values to ids.
import type { BandValue, ChainCard, Cell, NodeChip, Table } from '../contracts/ui';
import type { CompanyProfile, RanBy } from '../relate/engine';
import type { ChartInfo } from './breakdown';
import { LINKS_READ } from './render';
import type { ToolRun } from './tools';

export type ColType = 'node' | 'band' | 'int' | 'text' | 'chain' | 'link';
export interface Col { key: string; type: ColType; label?: string }
export interface NodeCell { id: string; label: string; name: string }
export type RowCell = NodeCell | BandValue | number | string;
export interface Lit { nodes: string[]; edges: string[] }
export interface Rows {
  id: string; tool: string; columns: Col[]; rows: Record<string, RowCell>[]; total: number; scope: string; links_read: string; ranBy: RanBy; ms: number; cut: boolean;
  /** The company or node the question was about (an id), when it had one. */
  subject?: string;
  /** The page graph's name for the subject, when this result lit it. */
  subjectName?: string;
  /** What a name search looked for (find_anyone's `q`): the typed name a "did you mean" card swaps in the visitor's question. */
  query?: string;
  profile?: Omit<CompanyProfile, 'stakes'>;
  /** owner_view only: the bands the store files on each controller link of the result, by link id (RelateResult.linkBands), when Relate read them. */
  bands?: Record<string, string[]>;
  /** What the engine said when it found nothing (its notice line), or why the tool failed. */
  notice?: string;
  /** A name search that found nothing: the page graph's names it may have meant, at most 5 (the same ones the model reads as did_you_mean). */
  suggest?: string[];
  /** Per row: the nodes and links that row lights on the graph, or null. */
  lit?: (Lit | null)[];
  /** A chain result (a path or an owner chain): the card the page already draws for it. */
  chain?: ChainCard;
  /** A breakdown result: what the binder needs to draw bars (breakdown.ts). */
  chart?: ChartInfo;
}

const isChip = (c: Cell): c is NodeChip => typeof c === 'object' && c !== null && 'id' in c && 'label' in c;
const isBand = (c: Cell): c is BandValue => typeof c === 'object' && c !== null && 'lo' in c && 'hi' in c;
const COL_TYPES: readonly string[] = ['node', 'int', 'text', 'band'];

function fromTable(t: Table, name: (c: NodeChip) => NodeCell): Pick<Rows, 'columns' | 'rows' | 'lit' | 'total'> & { cut: boolean } {
  const columns: Col[] = t.columns.filter((c) => COL_TYPES.includes(c.type)).map((c) => ({ key: c.key, type: c.type as ColType, label: c.label }));
  const rows = t.rows.map((r) => {
    const out: Record<string, RowCell> = {};
    for (const c of columns) {
      const v = r.cells[c.key];
      if (v === undefined) continue;
      out[c.key] = isChip(v) ? name(v) : isBand(v) ? { lo: v.lo, hi: v.hi, text: v.text } : (v as string | number);
    }
    return out;
  });
  const lit = t.rows.map((r): Lit | null => (r.on_hover && r.on_hover.do === 'highlight' ? { nodes: [...r.on_hover.nodes], edges: [...r.on_hover.edges] } : r.node ? { nodes: [r.node], edges: [] } : null));
  return { columns, rows, lit, total: t.total, cut: t.truncated };
}

/** The result `run` of a tool call as a table named `id` ("r1"). Never throws: a failed or empty result is a table with no rows and its words in `notice`. */
export function toRows(run: ToolRun, id: string): Rows {
  const base: Rows = {
    id, tool: run.name, columns: [], rows: [], total: 0, scope: run.scope ?? '', links_read: Object.hasOwn(LINKS_READ, run.name) ? LINKS_READ[run.name]! : '',
    ranBy: 'page', ms: 0, cut: false,
  };
  const result = run.result;
  if (!run.ok || !result) return { ...base, notice: run.error?.message ?? '' };
  const names = new Map<string, string>((run.named?.nodes ?? []).map(([i, , text]) => [i, text]));
  const name = (c: NodeChip): NodeCell => ({ id: c.id, label: c.label, name: names.get(c.id) ?? c.text });
  const args = result.args as Record<string, unknown>;
  const subject = [args.company, args.id, args.a].find((v): v is string => typeof v === 'string');
  const subjectName = subject ? names.get(subject) : undefined;
  const out: Rows = { ...base, ranBy: result.ranBy, ms: result.ms ?? 0, ...(subject ? { subject } : {}), ...(subjectName ? { subjectName } : {}), ...(run.name === 'find_anyone' && typeof args.q === 'string' ? { query: args.q } : {}), ...(run.suggest?.length ? { suggest: run.suggest.slice(0, 5).map(([, , n]) => n) } : {}) };
  if (result.companyProfile) {
    const { stakes: _stakes, ...profile } = result.companyProfile;
    out.profile = profile;
  }
  if (run.chart) out.chart = run.chart;
  if (result.linkBands) out.bands = result.linkBands;
  const comps = result.ui.components;
  const table = comps.find((c): c is Table => c.kind === 'table');
  const chain = comps.find((c): c is ChainCard => c.kind === 'chain_card');
  if (table) {
    const t = fromTable(table, name);
    if (run.name === 'owners_of') {
      const paths = t.lit?.map((lit) => lit?.nodes.map((node) => names.get(node)) ?? []) ?? [];
      if (paths.length > 0 && paths.every((path) => path.length > 1 && path.every(Boolean))) {
        t.columns.push({ key: 'path', type: 'text', label: 'Ownership path' });
        t.rows.forEach((row, i) => { row.path = paths[i]!.join(' → '); });
      }
    }
    Object.assign(out, { columns: t.columns, rows: t.rows, lit: t.lit, cut: t.cut, total: run.total ?? t.total });
    // owners_of: the page-built card of its first path of two links or more (tools.ts ownerChain), for the "who controls" card
    if (run.chain) out.chain = run.chain;
  } else if (chain) {
    const hops = chain.hops;
    out.columns = [{ key: 'who', type: 'node', label: 'Who' }, { key: 'link', type: 'text', label: 'Link' }];
    out.rows = hops.map((h) => ({ who: name(h.node), link: h.edge?.text ?? '' }));
    out.total = hops.length;
    out.chain = chain;
  }
  const note = comps.find((c) => c.kind === 'notice');
  if (out.rows.length === 0 && note && note.kind === 'notice') out.notice = note.text;
  return out;
}
