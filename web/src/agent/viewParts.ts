// What the binder and the default view share: the bound view (plain strings and ids, nothing the renderer must trust), how a cell is written
// as text, the run-time footer line, and the ranked rows both build. Names go through `nameOf`, so the binder can insist on the page graph's name.
import type { BoundBlock, BoundView, RankedRow, TableCell } from '../contracts/card';
import type { Lit, NodeCell, RowCell, Rows } from './rows';
import { RELATE_LINE } from './strings';

// The bound-view types live in contracts/card.ts (OWNER-1041, frozen); re-exported here so every importer keeps its path.
export type { BoundBlock, BoundView, FactRow, FlagItem, RankedRow, Side, TableCell } from '../contracts/card';
export type NameOf = (c: NodeCell) => string | null;

export const fmtInt = (n: number): string => n.toLocaleString('en-GB');
export const isNode = (c: RowCell | undefined): c is NodeCell => typeof c === 'object' && c !== null && 'id' in c;
export const isBandCell = (c: RowCell | undefined): c is { lo: number; hi: number; text: string } => typeof c === 'object' && c !== null && 'lo' in c;

/** A cell as shown: a node by its page graph name, a whole number with en-GB grouping, a band by its words. Null when a node has no name. */
export function cellText(c: RowCell | undefined, nameOf: NameOf): string | null {
  if (c === undefined) return '';
  if (isNode(c)) return nameOf(c);
  if (isBandCell(c)) return c.text;
  return typeof c === 'number' ? fmtInt(c) : c;
}

export function tableCell(c: RowCell | undefined, nameOf: NameOf): TableCell | null {
  const text = cellText(c, nameOf);
  if (text === null) return null;
  return isNode(c) ? { text, node: c.id } : text;
}

/** The one quiet line under an answer: the line that says Relate runs the queries (owner #1046, RELATE_LINE). None when the page ran any of them, so it never claims Relate for a page run. */
export function footerOf(results: Rows[]): string | null {
  const ran = results.filter((r) => r.rows.length > 0 || r.ranBy !== 'page');
  return ran.length > 0 && ran.every((r) => r.ranBy !== 'page') ? RELATE_LINE : null;
}

/** "Showing the top N of M", told by the page from the real counts, never by the model; null when every row is shown. */
export const cutNote = (shown: number, total: number): string | null => (total > shown ? `Showing the top ${fmtInt(shown)} of ${fmtInt(total)}` : null);

/** The nodes and links a view lights, including any nodes named by its sentences. */
export function litOf(blocks: BoundBlock[], sentenceNodes: Iterable<string> = []): Lit {
  const nodes = new Set(sentenceNodes), edges = new Set<string>();
  const add = (l: Lit | null | undefined) => { for (const n of l?.nodes ?? []) nodes.add(n); for (const e of l?.edges ?? []) edges.add(e); };
  for (const b of blocks) {
    if (b.k === 'ranked') for (const r of b.rows) { nodes.add(r.id); add(r.lit); }
    else if (b.k === 'table') for (const r of b.rows) {
      for (const c of r.cells) if (typeof c !== 'string') nodes.add(c.node);
      add(r.lit);
    }
    else if (b.k === 'groups') for (const g of b.groups) for (const r of g.rows) { nodes.add(r.id); add(r.lit); }
    else if (b.k === 'heading') nodes.add(b.id);
    else if (b.k === 'facts') for (const side of b.sides) { nodes.add(side.id); add(side.lit); }
    else if (b.k === 'flags') for (const item of b.items) for (const r of item.rows) { nodes.add(r.id); add(r.lit); }
    else if (b.k === 'chain') { add(b.chain.refs); for (const h of b.chain.hops) { nodes.add(h.node.id); if (h.edge) edges.add(h.edge.id); } }
  }
  return { nodes: [...nodes], edges: [...edges] };
}

/**
 * Ranked rows of a result: the first node column names the row, `value` (an int column) is the bar and the figure; with no int column the
 * row's words come from the band and text cells beside the name. Null when a node has no name (the caller refuses or skips).
 */
export function rankedRows(r: Rows, nameKey: string, valueKey: string | null, top: number, nameOf: NameOf, detail?: readonly string[]): RankedRow[] | null {
  const rest = r.columns.filter((c) => c.key !== nameKey && c.key !== valueKey && (c.type === 'band' || c.type === 'text' || c.type === 'int') && (detail === undefined || detail.includes(c.key)));
  const out: RankedRow[] = [];
  for (const [i, row] of r.rows.slice(0, top).entries()) {
    const n = row[nameKey];
    if (!isNode(n)) return null;
    const name = nameOf(n);
    if (name === null) return null;
    const v = valueKey === null ? undefined : row[valueKey];
    const text = typeof v === 'number' ? fmtInt(v) : rest.map((c) => (c.type === 'int' && c.label ? `${c.label} ${cellText(row[c.key], nameOf)}` : cellText(row[c.key], nameOf))).filter((t) => t).join(' · ');
    const lit = r.lit?.[i] ?? null;
    out.push({ id: n.id, name, kind: n.label, text, ...(typeof v === 'number' ? { value: v } : {}), ...(lit ? { lit } : {}) });
  }
  return out;
}

/**
 * The rows of a result grouped by a text column (owner_view and company_view), each group as ranked rows. A "None in this data." row is no node, so it is left out,
 * and so is a group left with no rows. `titles` words a group's title by its column text (the text with its first letter up where it has no word). Null when a row
 * names a node the page graph does not hold.
 */
export function groupRows(rows: Rows, groupKey: string, nameKey: string, nameOf: NameOf, titles: Record<string, string> = {}): { title: string; rows: RankedRow[] }[] | null {
  const detail = rows.columns.filter((c) => c.key !== groupKey && (c.type === 'band' || c.type === 'int' || c.type === 'text')).map((c) => c.key);
  const out: { title: string; rows: RankedRow[] }[] = [];
  for (const title of new Set(rows.rows.map((r) => String(r[groupKey] ?? '')))) {
    // `lit` stays aligned with the rows kept
    const keep = rows.rows.flatMap((r, i) => (String(r[groupKey] ?? '') === title && isNode(r[nameKey]) ? [i] : []));
    const sub: Rows = { ...rows, rows: keep.map((i) => rows.rows[i]!), ...(rows.lit ? { lit: keep.map((i) => rows.lit![i] ?? null) } : {}) };
    const ranked = rankedRows(sub, nameKey, null, 20, nameOf, detail);
    if (!ranked) return null;
    if (ranked.length > 0) out.push({ title: Object.hasOwn(titles, title) ? titles[title]! : title.charAt(0).toUpperCase() + title.slice(1), rows: ranked });
  }
  return out;
}
