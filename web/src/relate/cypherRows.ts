// The rows layer of tier 2 (AI-BRAIN-DESIGN sec 3.6, and L2 of the security ruling in LANE-14B-A2). Relate returns a node, a relationship or a path
// as a map with every property it holds (a Company carries status, address, accounts and the 128-number `tri` vector), and the gate accepts every
// projection form that can yield one. So nothing here passes such a value on: every node, relationship and path, and every list of them at any
// depth, is reduced to its page id (a node `c:...`, `e:...`, `p:...`; a relationship `r:...`, `o:...`, `m:...`; the link id says its type), and a list
// becomes the ids in it. Any other object is dropped. Scalars (the string, whole number and boolean a property access or an aggregate gives) stay.
// A scalar string that is a node id of the page graph becomes a node chip, named by the page graph, never by the query.
import type { JsonObject } from '../contracts/common';
import type { Action, Cell, EdgeChip, NodeChip, Table, TableRow } from '../contracts/ui';
import { TIER2_TABLE_TITLE } from './tier2Words';

const NODE_ID = /^[cep]:[A-Za-z0-9]{1,32}$/;
const EDGE_ID = /^[rom]:[A-Za-z0-9]{1,32}$/;

/** What is left of a value once every whole node, relationship and path is an id: a scalar or a list of those. */
type Reduced = string | number | boolean | null | Reduced[];
interface Seen { nodes: Set<string>; edges: Set<string> }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The page id inside a node or relationship map (properties.id), or null when it holds none of the right shape. */
function idOf(v: Record<string, unknown>): { id: string; edge: boolean } | null {
  const id = isObj(v.properties) ? v.properties.id : undefined;
  if (typeof id !== 'string') return null;
  if (v.kind === 'node' && NODE_ID.test(id)) return { id, edge: false };
  if (v.kind === 'relationship' && EDGE_ID.test(id)) return { id, edge: true };
  return null;
}

/** Walk any value; a node or relationship map becomes its id (and is noted in `seen`), a list is walked element by element, any other map is dropped. */
export function reduceValue(v: unknown, seen: Seen): Reduced {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.map((x) => reduceValue(x, seen));
  if (isObj(v)) {
    const k = idOf(v);
    if (!k) return null;
    (k.edge ? seen.edges : seen.nodes).add(k.id);
    return k.id;
  }
  return null;
}

/** A reduced list as text: its ids in order, a list inside a list in brackets. Nothing in it but scalars. */
function listText(l: Reduced[]): string {
  return l.flatMap((x) => (Array.isArray(x) ? [`[${listText(x)}]`] : x === null ? [] : [String(x)])).join(', ');
}

export interface PageIds { node(id: string): NodeChip | undefined; edge(id: string): EdgeChip | undefined }

export interface ReadRows { table: Table; nodes: string[]; edges: string[] }

/** The table the model and the page read for one Relate answer. Ids the page graph does not hold are kept as text and never lit. */
export function rowsTable(columns: string[], rows: JsonObject[], page: PageIds): ReadRows {
  const all: Seen = { nodes: new Set(), edges: new Set() };
  const body: { cells: Record<string, Cell>; nodes: string[]; edges: string[] }[] = rows.map((row) => {
    const seen: Seen = { nodes: new Set(), edges: new Set() };
    const cells: Record<string, Cell> = {};
    const chips: string[] = [];
    for (const key of columns) {
      const r = reduceValue(row[key], seen);
      if (Array.isArray(r)) cells[key] = listText(r);
      else if (typeof r === 'string') {
        const chip = NODE_ID.test(r) ? page.node(r) : undefined;
        if (chip) { cells[key] = chip; chips.push(chip.id); seen.nodes.add(chip.id); } else cells[key] = r;
      } else if (typeof r === 'number') cells[key] = Number.isSafeInteger(r) ? r : String(r);
      else cells[key] = r === null ? '' : String(r);
    }
    const edges = [...seen.edges].filter((id) => page.edge(id));
    // a link is named with both its ends, so the model reads "who holds what" from the page graph and not from a bare id
    for (const e of edges) { seen.nodes.add(page.edge(e)!.src); seen.nodes.add(page.edge(e)!.dst); }
    const nodes = [...seen.nodes].filter((id) => page.node(id));
    for (const n of nodes) all.nodes.add(n);
    for (const e of edges) all.edges.add(e);
    return { cells, nodes, edges };
  });
  // a column is a node column when every cell is a node chip, a whole-number column when every cell is a number, else text
  const type = (key: string): Table['columns'][number]['type'] => {
    const cs = body.map((b) => b.cells[key]!);
    if (cs.length > 0 && cs.every((c) => typeof c === 'object' && 'id' in c)) return 'node';
    if (cs.length > 0 && cs.every((c) => typeof c === 'number')) return 'int';
    return 'text';
  };
  const types = Object.fromEntries(columns.map((k) => [k, type(k)]));
  const tableRows: TableRow[] = body.map((b, i) => {
    for (const k of columns) if (types[k] === 'text') { const c = b.cells[k]!; if (typeof c === 'object' && 'id' in c) b.cells[k] = c.id; else if (typeof c === 'number') b.cells[k] = String(c); }
    const first = b.nodes[0] ?? null;
    const hover: Action | null = b.nodes.length + b.edges.length > 0 ? { do: 'highlight', nodes: b.nodes, edges: b.edges } : null;
    return { key: `q${i}`, node: first, cells: b.cells, on_click: first ? { do: 'zoom', node: first } : null, on_hover: hover };
  });
  const nodes = [...all.nodes];
  const edges = [...all.edges];
  const table: Table = {
    kind: 'table', key: 'c0', title: TIER2_TABLE_TITLE, refs: { nodes, edges }, truncated: false, variant: 'rows',
    columns: columns.map((k) => ({ key: k, label: k, type: types[k]!, sortable: false })),
    rows: tableRows, sort: { key: columns[0] ?? 'rank', order: 'asc' }, total: tableRows.length,
  };
  return { table, nodes, edges };
}
