// TS shapes of contracts/ui_payload.schema.json (DN 17.4.2, format "ubograph-ui/1"). Ints and strings only.
// Ids: nodes c: company, e: entity, p: person; edges r: controls, o: officer, m: maybe-same. A person id is per company.
import {
  ContractError, arr, bool, int, jsonValue, nullable, obj, oneOf, pattern, str,
  type JsonObject, type JsonValue,
} from './common';

export const UI_FORMAT = 'ubograph-ui/1';
export const COMPONENT_KINDS = ['chain_card', 'band_chart', 'table', 'mini_graph', 'cypher_block', 'answer', 'notice'] as const;
export const CHAIN_VARIANTS = ['owners', 'path', 'outside_uk'] as const;
export const TABLE_VARIANTS = ['ranked', 'list', 'facts', 'signals', 'rows'] as const;
export const TABLE_COLUMN_TYPES = ['rank', 'node', 'text', 'int', 'band'] as const;
export const MINI_GRAPH_LAYOUTS = ['tree', 'force', 'columns', 'loop'] as const;
export const BAND_CHART_MODES = ['band', 'count'] as const;
export const NOTICE_LEVELS = ['info', 'refused', 'error'] as const;
export const VERDICTS = ['supported', 'unsupported', 'invalid'] as const;
export const NODE_LABELS = ['Company', 'Entity', 'Person'] as const;
export const EDGE_TYPES = ['CONTROLS', 'OFFICER_OF'] as const;
export const SOURCE_KINDS = ['tool', 'step', 'answer'] as const;
export const NONE_REASONS = [null, 'restored_view', 'no_rows'] as const;
export const QUERY_ORIGINS = ['typed', 'agent', 'translator', 'user'] as const;
export const SORT_ORDERS = ['asc', 'desc'] as const;

export type NodeId = string; // ^[cep]:[A-Za-z0-9]{1,32}$
export type EdgeId = string; // ^[rom]:[A-Za-z0-9]{1,32}$
export type Digest = string; // 64 lowercase hex

export interface NodeChip { id: NodeId; label: (typeof NODE_LABELS)[number]; text: string; sub: string | null; badge: string | null }
export interface EdgeChip {
  id: EdgeId; type: (typeof EDGE_TYPES)[number]; src: NodeId; dst: NodeId;
  lo: number | null; hi: number | null; text: string | null;
}
export interface BandValue { lo: number; hi: number; text: string }
export interface Refs { nodes: NodeId[]; edges: EdgeId[] }
/** Placeholder until S2u tightens it to graph_commands.schema.json: an object with `op`, no float anywhere. */
export type Command = { op: string } & JsonObject;

export type Action =
  | { do: 'zoom'; node: NodeId }
  | { do: 'highlight'; nodes: NodeId[]; edges: EdgeId[] }
  | { do: 'run'; command: Command }
  | { do: 'copy'; text: string };

interface Base { key: string; title: string; refs: Refs; truncated: boolean }
export interface ChainCard extends Base {
  kind: 'chain_card'; variant: (typeof CHAIN_VARIANTS)[number]; reason: string | null; layers: number;
  hops: { node: NodeChip; edge: EdgeChip | null }[]; effective: BandValue | null;
}
export interface BandBar {
  key: string; node: NodeChip | null; label: string; lo: number; hi: number; value: number | null;
  text: string; edge_ids: EdgeId[]; on_click: Action | null;
}
export interface BandChart extends Base { kind: 'band_chart'; mode: (typeof BAND_CHART_MODES)[number]; scale_max: number; bars: BandBar[] }
export type Cell = string | number | NodeChip | BandValue;
export interface TableRow { key: string; node: NodeId | null; cells: Record<string, Cell>; on_click: Action | null; on_hover: Action | null }
export interface Table extends Base {
  kind: 'table'; variant: (typeof TABLE_VARIANTS)[number];
  columns: { key: string; label: string; type: (typeof TABLE_COLUMN_TYPES)[number]; sortable: boolean }[];
  rows: TableRow[]; sort: { key: string; order: (typeof SORT_ORDERS)[number] }; total: number;
}
export interface MiniGraph extends Base {
  kind: 'mini_graph'; layout: (typeof MINI_GRAPH_LAYOUTS)[number]; nodes: NodeChip[]; edges: EdgeChip[];
  focus: NodeId | null; groups: [NodeId, NodeId[]][] | null;
}
export interface CypherQuery {
  name: string; text: string; params: JsonObject; params_cut: { key: string; total: number }[];
  origin: (typeof QUERY_ORIGINS)[number]; count: number;
}
export interface CypherBlock extends Base {
  kind: 'cypher_block'; queries: CypherQuery[]; shaping: string[]; copy_text: string; none_reason: (typeof NONE_REASONS)[number];
}
export interface Claim {
  text: string; verdict: (typeof VERDICTS)[number]; reasons: string[]; edges: EdgeId[]; nodes: NodeId[]; on_click: Action;
}
export interface Answer extends Base { kind: 'answer'; text: string; measure_text: string | null; claims: Claim[] }
export interface Notice extends Base { kind: 'notice'; level: (typeof NOTICE_LEVELS)[number]; code: string; text: string }
export type Component = ChainCard | BandChart | Table | MiniGraph | CypherBlock | Answer | Notice;

/**
 * `lightOnly` is the page's own, never in a payload (parseUiPayload reads three keys and drops the rest): the report's hover or keyboard focus on a
 * line. The graph then only lights what it already shows, with no node added and no camera move (OWNER-983); the sync that picked the picture stays.
 */
export interface Sync { highlight: Refs; glow: NodeId[]; focus: NodeId | null; lightOnly?: true }
export interface UiPayload {
  format: typeof UI_FORMAT;
  source: { kind: (typeof SOURCE_KINDS)[number]; tools: string[]; digests: Digest[] };
  caption: string | null;
  components: Component[];
  sync: Sync;
  mascot: { event: 'gesture'; target: NodeId } | null;
}

const nodeId = (x: unknown, p: string): NodeId => pattern(x, p, /^[cep]:[A-Za-z0-9]{1,32}$/, 'a node id (c:, e: or p:)');
const edgeId = (x: unknown, p: string): EdgeId => pattern(x, p, /^[rom]:[A-Za-z0-9]{1,32}$/, 'an edge id (r:, o: or m:)');
const companyId = (x: unknown, p: string): NodeId => pattern(x, p, /^c:[A-Za-z0-9]{1,32}$/, 'a company id (c:)');
const digest = (x: unknown, p: string): Digest => pattern(x, p, /^[0-9a-f]{64}$/, '64 hex characters');
const key = (x: unknown, p: string): string => pattern(x, p, /^c[0-9]+$/, 'a component key like c0');
const strings = (x: unknown, p: string) => arr(x, p, str);
const percent = (x: unknown, p: string) => int(x, p, 0, 10000);
const nodeIds = (x: unknown, p: string) => arr(x, p, nodeId);
const edgeIds = (x: unknown, p: string) => arr(x, p, edgeId);

export function parseNodeChip(x: unknown, p = 'node'): NodeChip {
  const o = obj(x, p, ['id', 'label', 'text', 'sub', 'badge']);
  return {
    id: nodeId(o.id, `${p}.id`), label: oneOf(o.label, `${p}.label`, NODE_LABELS), text: str(o.text, `${p}.text`),
    sub: nullable(o.sub, `${p}.sub`, str), badge: nullable(o.badge, `${p}.badge`, str),
  };
}

export function parseEdgeChip(x: unknown, p = 'edge'): EdgeChip {
  const o = obj(x, p, ['id', 'type', 'src', 'dst', 'lo', 'hi', 'text']);
  const type = oneOf(o.type, `${p}.type`, EDGE_TYPES);
  const dst = type === 'CONTROLS'
    ? pattern(o.dst, `${p}.dst`, /^[ce]:[A-Za-z0-9]{1,32}$/, 'a company or entity id (c: or e:)')
    : companyId(o.dst, `${p}.dst`);
  return {
    id: edgeId(o.id, `${p}.id`), type, src: nodeId(o.src, `${p}.src`),
    dst, lo: nullable(o.lo, `${p}.lo`, percent), hi: nullable(o.hi, `${p}.hi`, percent),
    text: nullable(o.text, `${p}.text`, str),
  };
}

function band(x: unknown, p: string): BandValue {
  const o = obj(x, p, ['lo', 'hi', 'text']);
  return { lo: percent(o.lo, `${p}.lo`), hi: percent(o.hi, `${p}.hi`), text: str(o.text, `${p}.text`) };
}

function refs(x: unknown, p: string): Refs {
  const o = obj(x, p, ['nodes', 'edges']);
  return { nodes: nodeIds(o.nodes, `${p}.nodes`), edges: edgeIds(o.edges, `${p}.edges`) };
}

function command(x: unknown, p: string): Command {
  const o = obj(x, p, ['op']);
  if (typeof o.op !== 'string' || o.op === '') throw new ContractError(`${p}.op`, 'must be a non-empty string');
  return jsonValue(o, p) as Command;
}

function action(x: unknown, p: string): Action {
  const o = obj(x, p, ['do']);
  switch (o.do) {
    case 'zoom': return { do: 'zoom', node: nodeId(o.node, `${p}.node`) };
    case 'highlight': return { do: 'highlight', nodes: nodeIds(o.nodes, `${p}.nodes`), edges: edgeIds(o.edges, `${p}.edges`) };
    case 'run': return { do: 'run', command: command(o.command, `${p}.command`) };
    case 'copy': return { do: 'copy', text: str(o.text, `${p}.text`) };
    default: throw new ContractError(`${p}.do`, 'must be one of zoom, highlight, run, copy');
  }
}

function base(o: Record<string, unknown>, p: string): Base {
  return { key: key(o.key, `${p}.key`), title: str(o.title, `${p}.title`), refs: refs(o.refs, `${p}.refs`), truncated: bool(o.truncated, `${p}.truncated`) };
}

const need = (o: Record<string, unknown>, p: string, keys: string[]) => obj(o, p, ['kind', 'key', 'title', 'refs', 'truncated', ...keys]);

function component(x: unknown, p: string): Component {
  const o = obj(x, p, ['kind']);
  const kind = oneOf(o.kind, `${p}.kind`, COMPONENT_KINDS);
  switch (kind) {
    case 'chain_card': {
      need(o, p, ['variant', 'reason', 'layers', 'hops', 'effective']);
      return {
        ...base(o, p), kind, variant: oneOf(o.variant, `${p}.variant`, CHAIN_VARIANTS), reason: nullable(o.reason, `${p}.reason`, str),
        layers: int(o.layers, `${p}.layers`, 0),
        hops: arr(o.hops, `${p}.hops`, (h, hp) => {
          const ho = obj(h, hp, ['node', 'edge']);
          return { node: parseNodeChip(ho.node, `${hp}.node`), edge: nullable(ho.edge, `${hp}.edge`, parseEdgeChip) };
        }),
        effective: nullable(o.effective, `${p}.effective`, band),
      };
    }
    case 'band_chart': {
      need(o, p, ['mode', 'scale_max', 'bars']);
      return {
        ...base(o, p), kind, mode: oneOf(o.mode, `${p}.mode`, BAND_CHART_MODES), scale_max: int(o.scale_max, `${p}.scale_max`, 1),
        bars: arr(o.bars, `${p}.bars`, (b, bp) => {
          const bo = obj(b, bp, ['key', 'node', 'label', 'lo', 'hi', 'value', 'text', 'edge_ids', 'on_click']);
          return {
            key: str(bo.key, `${bp}.key`), node: nullable(bo.node, `${bp}.node`, parseNodeChip), label: str(bo.label, `${bp}.label`),
            lo: int(bo.lo, `${bp}.lo`, 0), hi: int(bo.hi, `${bp}.hi`, 0), value: nullable(bo.value, `${bp}.value`, (v, vp) => int(v, vp, 0)),
            text: str(bo.text, `${bp}.text`), edge_ids: edgeIds(bo.edge_ids, `${bp}.edge_ids`), on_click: nullable(bo.on_click, `${bp}.on_click`, action),
          };
        }),
      };
    }
    case 'table': {
      need(o, p, ['variant', 'columns', 'rows', 'sort', 'total']);
      const sort = obj(o.sort, `${p}.sort`, ['key', 'order']);
      return {
        ...base(o, p), kind, variant: oneOf(o.variant, `${p}.variant`, TABLE_VARIANTS),
        columns: arr(o.columns, `${p}.columns`, (c, cp) => {
          const co = obj(c, cp, ['key', 'label', 'type', 'sortable']);
          return { key: str(co.key, `${cp}.key`), label: str(co.label, `${cp}.label`), type: oneOf(co.type, `${cp}.type`, TABLE_COLUMN_TYPES), sortable: bool(co.sortable, `${cp}.sortable`) };
        }),
        rows: arr(o.rows, `${p}.rows`, (r, rp) => {
          const ro = obj(r, rp, ['key', 'node', 'cells', 'on_click', 'on_hover']);
          const cells = obj(ro.cells, `${rp}.cells`);
          return {
            key: str(ro.key, `${rp}.key`), node: nullable(ro.node, `${rp}.node`, nodeId),
            cells: Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, cell(v, `${rp}.cells.${k}`)])),
            on_click: nullable(ro.on_click, `${rp}.on_click`, action), on_hover: nullable(ro.on_hover, `${rp}.on_hover`, action),
          };
        }),
        sort: { key: str(sort.key, `${p}.sort.key`), order: oneOf(sort.order, `${p}.sort.order`, SORT_ORDERS) },
        total: int(o.total, `${p}.total`, 0),
      };
    }
    case 'mini_graph': {
      need(o, p, ['layout', 'nodes', 'edges', 'focus', 'groups']);
      return {
        ...base(o, p), kind, layout: oneOf(o.layout, `${p}.layout`, MINI_GRAPH_LAYOUTS),
        nodes: arr(o.nodes, `${p}.nodes`, parseNodeChip, 60), edges: arr(o.edges, `${p}.edges`, parseEdgeChip, 120),
        focus: nullable(o.focus, `${p}.focus`, nodeId),
        groups: nullable(o.groups, `${p}.groups`, (g, gp) =>
          arr(g, gp, (pair, pp): [NodeId, NodeId[]] => {
            if (!Array.isArray(pair) || pair.length !== 2) throw new ContractError(pp, 'must be a pair [id, ids]');
            return [nodeId(pair[0], `${pp}[0]`), nodeIds(pair[1], `${pp}[1]`)];
          })),
      };
    }
    case 'cypher_block': {
      need(o, p, ['queries', 'shaping', 'copy_text', 'none_reason']);
      const reason = o.none_reason;
      if (!(NONE_REASONS as readonly unknown[]).includes(reason)) throw new ContractError(`${p}.none_reason`, 'must be null, restored_view or no_rows');
      return {
        ...base(o, p), kind,
        queries: arr(o.queries, `${p}.queries`, (q, qp) => {
          const qo = obj(q, qp, ['name', 'text', 'params', 'params_cut', 'origin', 'count']);
          return {
            name: str(qo.name, `${qp}.name`), text: str(qo.text, `${qp}.text`), params: jsonValue(obj(qo.params, `${qp}.params`), `${qp}.params`) as JsonObject,
            params_cut: arr(qo.params_cut, `${qp}.params_cut`, (c, cp) => {
              const co = obj(c, cp, ['key', 'total']);
              return { key: str(co.key, `${cp}.key`), total: int(co.total, `${cp}.total`, 0) };
            }),
            origin: oneOf(qo.origin, `${qp}.origin`, QUERY_ORIGINS), count: int(qo.count, `${qp}.count`, 1),
          };
        }),
        shaping: strings(o.shaping, `${p}.shaping`), copy_text: str(o.copy_text, `${p}.copy_text`),
        none_reason: reason as (typeof NONE_REASONS)[number],
      };
    }
    case 'answer': {
      need(o, p, ['text', 'measure_text', 'claims']);
      return {
        ...base(o, p), kind, text: str(o.text, `${p}.text`), measure_text: nullable(o.measure_text, `${p}.measure_text`, str),
        claims: arr(o.claims, `${p}.claims`, (c, cp) => {
          const co = obj(c, cp, ['text', 'verdict', 'reasons', 'edges', 'nodes', 'on_click']);
          return {
            text: str(co.text, `${cp}.text`), verdict: oneOf(co.verdict, `${cp}.verdict`, VERDICTS), reasons: strings(co.reasons, `${cp}.reasons`),
            edges: edgeIds(co.edges, `${cp}.edges`), nodes: nodeIds(co.nodes, `${cp}.nodes`), on_click: action(co.on_click, `${cp}.on_click`),
          };
        }),
      };
    }
    case 'notice': {
      need(o, p, ['level', 'code', 'text']);
      if (o.code === '') throw new ContractError(`${p}.code`, 'must not be empty');
      return { ...base(o, p), kind, level: oneOf(o.level, `${p}.level`, NOTICE_LEVELS), code: str(o.code, `${p}.code`), text: str(o.text, `${p}.text`) };
    }
  }
}

function cell(x: unknown, p: string): Cell {
  if (typeof x === 'string') return x;
  if (typeof x === 'number') return int(x, p);
  const o = obj(x, p);
  return 'label' in o ? parseNodeChip(o, p) : band(o, p);
}

export function parseUiPayload(x: unknown): UiPayload {
  const o = obj(x, 'payload', ['format', 'source', 'caption', 'components', 'sync', 'mascot']);
  if (o.format !== UI_FORMAT) throw new ContractError('payload.format', `must be ${UI_FORMAT}`);
  const source = obj(o.source, 'payload.source', ['kind', 'tools', 'digests']);
  const sync = obj(o.sync, 'payload.sync', ['highlight', 'glow', 'focus']);
  return {
    format: UI_FORMAT,
    source: {
      kind: oneOf(source.kind, 'payload.source.kind', SOURCE_KINDS), tools: strings(source.tools, 'payload.source.tools'),
      digests: arr(source.digests, 'payload.source.digests', digest),
    },
    caption: nullable(o.caption, 'payload.caption', str),
    components: arr(o.components, 'payload.components', component, 8),
    sync: {
      highlight: refs(sync.highlight, 'payload.sync.highlight'), glow: nodeIds(sync.glow, 'payload.sync.glow'),
      focus: nullable(sync.focus, 'payload.sync.focus', nodeId),
    },
    mascot: nullable(o.mascot, 'payload.mascot', (m, mp) => {
      const mo = obj(m, mp, ['event', 'target']);
      if (mo.event !== 'gesture') throw new ContractError(`${mp}.event`, 'must be gesture');
      return { event: 'gesture', target: nodeId(mo.target, `${mp}.target`) };
    }),
  };
}

export type { JsonObject, JsonValue };
export { ContractError } from './common';
