// Can this part be drawn at all? A light structural check, one per kind, of the fields a view reads. It is not the contract
// parser (parseUiPayload does that upstream); it exists so a part that slipped past, or a payload given as is, becomes a calm
// notice instead of a throw. Preact's server renderer has no error boundary, so this runs before drawing on both sides.
// Every enum (table variant and column type, chain variant, band mode, mini graph layout, notice level) is checked against the lists in
// contracts/ui.ts: a value the contract does not know is a notice, never a guess. Claim verdicts are NOT checked here: the answer view
// itself makes a claim with an unknown verdict unsupported (the safe case), so the rest of the answer still reads.
import { BAND_CHART_MODES, CHAIN_VARIANTS, MINI_GRAPH_LAYOUTS, NOTICE_LEVELS, TABLE_COLUMN_TYPES, TABLE_VARIANTS } from '../contracts/ui';

type Rec = Record<string, unknown>;
const rec = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown): x is string => typeof x === 'string';
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const list = (x: unknown, each: (item: unknown) => boolean): boolean => Array.isArray(x) && x.every(each);
const oneOf = (x: unknown, allowed: readonly string[]): boolean => str(x) && allowed.includes(x);
const orNull = (x: unknown, ok: (v: unknown) => boolean): boolean => x === null || x === undefined || ok(x);

const chip = (x: unknown): boolean => rec(x) && str(x['id']) && str(x['text']) && str(x['label']);
const edge = (x: unknown): boolean => rec(x) && str(x['id']) && str(x['src']) && str(x['dst']);
const band = (x: unknown): boolean => rec(x) && num(x['lo']) && num(x['hi']) && str(x['text']);
// a table cell is text, a number, a node chip (has a label) or a band (has a lo); anything else cannot be drawn
const cell = (x: unknown): boolean => x === undefined || str(x) || num(x) || (rec(x) && ('label' in x ? chip(x) : 'lo' in x ? band(x) : false));
const cut = (x: unknown): boolean => rec(x) && str(x['key']) && num(x['total']);
const group = (x: unknown): boolean => Array.isArray(x) && x.length === 2 && str(x[0]) && list(x[1], str);
const action = (x: unknown): boolean => rec(x) && str(x['do']);

const KINDS: Record<string, (c: Rec) => boolean> = {
  chain_card: (c) =>
    oneOf(c['variant'], CHAIN_VARIANTS) &&
    num(c['layers']) &&
    list(c['hops'], (h) => rec(h) && chip(h['node']) && orNull(h['edge'], edge)) &&
    orNull(c['effective'], band),
  band_chart: (c) =>
    oneOf(c['mode'], BAND_CHART_MODES) &&
    num(c['scale_max']) &&
    list(c['bars'], (b) => rec(b) && str(b['key']) && str(b['label']) && str(b['text']) && num(b['lo']) && num(b['hi']) && orNull(b['node'], chip) && list(b['edge_ids'], str) && orNull(b['on_click'], action)),
  table: (c) =>
    oneOf(c['variant'], TABLE_VARIANTS) &&
    list(c['columns'], (col) => rec(col) && str(col['key']) && str(col['label']) && oneOf(col['type'], TABLE_COLUMN_TYPES)) &&
    list(c['rows'], (r) => rec(r) && str(r['key']) && rec(r['cells']) && Object.values(r['cells']).every(cell) && orNull(r['on_click'], action) && orNull(r['on_hover'], action)) &&
    rec(c['sort']) && str((c['sort'] as Rec)['key']) && num(c['total']),
  mini_graph: (c) => oneOf(c['layout'], MINI_GRAPH_LAYOUTS) && list(c['nodes'], chip) && list(c['edges'], edge) && orNull(c['groups'], (g) => list(g, group)),
  cypher_block: (c) =>
    list(c['queries'], (q) => rec(q) && str(q['name']) && str(q['text']) && rec(q['params']) && list(q['params_cut'], cut) && num(q['count'])) &&
    list(c['shaping'], str) && str(c['copy_text']),
  // a claim's verdict and its id lists are NOT checked: the answer view makes a bad one unsupported (the safe case)
  answer: (c) => str(c['text']) && list(c['claims'], (k) => rec(k) && str(k['text'])),
  notice: (c) => oneOf(c['level'], NOTICE_LEVELS) && str(c['code']) && str(c['text']),
};

/** True when the part has the fields its view reads. Every part also needs a title, as the card shell prints it. */
export function isDrawable(kind: string, c: Rec): boolean {
  const check = KINDS[kind];
  if (!check) return false;
  if (kind !== 'notice' && !str(c['title'])) return false;
  try {
    return check(c);
  } catch {
    return false;
  }
}
