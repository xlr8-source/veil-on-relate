// The view spec the model's `present` tool sends (AI-BRAIN-DESIGN sec 2.1): data with closed keys, parsed like a contract file. Raw HTML,
// markup, URLs and code have no field to live in, so anything outside these keys throws a ContractError. Refs name rows of this question's
// results and are checked against the rows by the binder (agent/bind.ts), not here:
//   "r1" a result, "r1.2" its 2nd row (rows count from 1), "r1.2.held" one cell, "r1.total" the full count, "r1.count" the rows returned.
// A spec with only v and saved asks the page to build the lead and blocks from that result.
import { ContractError, arr, int, obj, str } from '../contracts/common';

export type Ref = string;
export interface Sentence { t: string; s: Ref[] }
export type Block =
  | { k: 'heading'; v: Ref }
  | { k: 'stat'; v: Ref; label: string }
  | { k: 'ranked'; r: Ref; name: string; value: string; top?: number }
  | { k: 'table'; r: Ref; cols: string[]; top?: number }
  | { k: 'chain'; r: Ref }
  | { k: 'owner'; r: Ref }
  | { k: 'company'; r: Ref }
  | { k: 'facts'; r: Ref }
  | { k: 'compare'; a: Ref; b: Ref }
  | { k: 'bars'; r: Ref; top?: number; as?: 'count' | 'share' };
export const GRAPH_ACTIONS = ['highlight', 'focus', 'circle', 'clusters', 'show_all'] as const;
export interface Graph { do: (typeof GRAPH_ACTIONS)[number]; r?: Ref; depth?: 1 | 2; top?: number }
export type ViewSpec =
  | { v: 1; lead: Sentence; more?: Sentence; blocks?: Block[]; saved?: Ref; graph?: Graph }
  | { v: 1; saved: Ref; lead?: never; more?: never; blocks?: never; graph?: never };

const REF = /^r[1-9][0-9]{0,1}(\.(total|count|profile\.[a-z_]{1,20}|[1-9][0-9]{0,2}(\.[A-Za-z_][A-Za-z0-9_]{0,30})?))?$/;
const RESULT = /^r[1-9][0-9]{0,1}$/;
const KEY = /^[A-Za-z_][A-Za-z0-9_]{0,30}$/;

/** Only these keys may be present: a closed object. */
function closed(o: Record<string, unknown>, keys: readonly string[], path: string): void {
  for (const k of Object.keys(o)) if (!keys.includes(k)) throw new ContractError(`${path}.${k}`, 'is not a key of the view spec');
}
function ref(x: unknown, path: string, pattern: RegExp = REF): string {
  const s = str(x, path);
  if (!pattern.test(s)) throw new ContractError(path, 'is not a reference to a result');
  return s;
}
function text(x: unknown, path: string, max: number): string {
  const s = str(x, path);
  if (s.trim() === '' || [...s].length > max) throw new ContractError(path, `must be 1 to ${max} characters`);
  return s;
}
function sentence(x: unknown, path: string): Sentence {
  const o = obj(x, path, ['t', 's']);
  closed(o, ['t', 's'], path);
  return { t: text(o.t, `${path}.t`, 180), s: arr(o.s, `${path}.s`, (v, p) => ref(v, p), 6) };
}
const top = (x: unknown, path: string) => int(x, path, 1, 20);

function block(x: unknown, path: string): Block {
  const o = obj(x, path, ['k']);
  switch (o.k) {
    case 'heading': closed(o, ['k', 'v'], path); return { k: 'heading', v: ref(obj(o, path, ['v']).v, `${path}.v`) };
    case 'stat': closed(o, ['k', 'v', 'label'], path); return { k: 'stat', v: ref(obj(o, path, ['v', 'label']).v, `${path}.v`), label: text(o.label, `${path}.label`, 60) };
    case 'ranked': {
      closed(o, ['k', 'r', 'name', 'value', 'top'], path);
      obj(o, path, ['r', 'name', 'value']);
      const b: Block = { k: 'ranked', r: ref(o.r, `${path}.r`, RESULT), name: ref(o.name, `${path}.name`, KEY), value: ref(o.value, `${path}.value`, KEY) };
      if (o.top !== undefined) b.top = top(o.top, `${path}.top`);
      return b;
    }
    case 'table': {
      closed(o, ['k', 'r', 'cols', 'top'], path);
      obj(o, path, ['r', 'cols']);
      const cols = arr(o.cols, `${path}.cols`, (v, p) => ref(v, p, KEY), 4);
      if (cols.length === 0) throw new ContractError(`${path}.cols`, 'must name at least one column');
      const b: Block = { k: 'table', r: ref(o.r, `${path}.r`, RESULT), cols };
      if (o.top !== undefined) b.top = top(o.top, `${path}.top`);
      return b;
    }
    case 'compare':
      closed(o, ['k', 'a', 'b'], path);
      obj(o, path, ['a', 'b']);
      return { k: 'compare', a: ref(o.a, `${path}.a`, RESULT), b: ref(o.b, `${path}.b`, RESULT) };
    case 'bars': {
      // a chart (OWNER-1039 ADD2 chart): the model picks the result, how many bars and counts or shares; every word on the chart is the page's, so there is no title, label or colour key
      closed(o, ['k', 'r', 'top', 'as'], path);
      obj(o, path, ['r']);
      const b: Block = { k: 'bars', r: ref(o.r, `${path}.r`, RESULT) };
      if (o.top !== undefined) b.top = int(o.top, `${path}.top`, 3, 12);
      if (o.as !== undefined) {
        if (o.as !== 'count' && o.as !== 'share') throw new ContractError(`${path}.as`, 'must be count or share');
        b.as = o.as;
      }
      return b;
    }
    case 'chain': case 'owner': case 'company': case 'facts':
      closed(o, ['k', 'r'], path);
      return { k: o.k, r: ref(obj(o, path, ['r']).r, `${path}.r`, RESULT) };
    default: throw new ContractError(`${path}.k`, 'is not a block kind');
  }
}

function graph(x: unknown, path: string): Graph {
  const o = obj(x, path, ['do']);
  closed(o, ['do', 'r', 'depth', 'top'], path);
  if (!(GRAPH_ACTIONS as readonly unknown[]).includes(o.do)) throw new ContractError(`${path}.do`, 'is not a graph action');
  const g: Graph = { do: o.do as Graph['do'] };
  if (o.r !== undefined) g.r = ref(o.r, `${path}.r`);
  if (o.depth !== undefined) g.depth = int(o.depth, `${path}.depth`, 1, 2) as 1 | 2;
  if (o.top !== undefined) g.top = int(o.top, `${path}.top`, 1, 300);
  return g;
}

/** The spec a JSON text holds, or a ContractError that names the first problem (the model reads it as the reason and may try once more). */
export function parseViewSpec(json: string): ViewSpec {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new ContractError('spec', 'is not JSON');
  }
  const o = obj(raw, 'spec', ['v']);
  if (o.v !== 1) throw new ContractError('spec.v', 'must be 1');
  if (!Object.hasOwn(o, 'lead')) {
    closed(o, ['v', 'saved'], 'spec');
    return { v: 1, saved: ref(o.saved, 'spec.saved', RESULT) };
  }
  closed(o, ['v', 'lead', 'more', 'blocks', 'saved', 'graph'], 'spec');
  const spec: ViewSpec = { v: 1, lead: sentence(o.lead, 'spec.lead') };
  if (o.more !== undefined) spec.more = sentence(o.more, 'spec.more');
  if (o.blocks !== undefined) {
    const blocks = arr(o.blocks, 'spec.blocks', block, 4);
    if (blocks.length === 0) throw new ContractError('spec.blocks', 'must hold 1 to 4 blocks');
    spec.blocks = blocks;
  }
  if (o.saved !== undefined) spec.saved = ref(o.saved, 'spec.saved', RESULT);
  if (o.graph !== undefined) spec.graph = graph(o.graph, 'spec.graph');
  return spec;
}
