export interface LabelFacts { count: number; keys: string[] }
export interface SchemaFacts { nodes: Record<string, LabelFacts>; links: Record<string, LabelFacts> }
export const SCHEMA_TABLE: { readonly nodes: Readonly<Record<string, readonly string[]>>; readonly links: Readonly<Record<string, readonly string[]>> };
export const SCHEMA_OPTIONAL: Readonly<Record<string, readonly string[]>>;
export const PACK_LIMITS: { readonly rawBytes: number; readonly gzBytes: number };
export const RL_LIMITS: { readonly bytes: number };
export const SCHEMA_WORDS: {
  readonly noNodes: (label: string) => string;
  readonly noLinks: (type: string) => string;
  readonly noProperty: (what: string, kind: 'nodes' | 'links', key: string) => string;
  readonly more: (n: number) => string;
};
export function checkSchema(facts: SchemaFacts): string[];
export function factsFromPackLines(lines: Iterable<[string, Record<string, unknown>]>): SchemaFacts;
export function checkCounts(counts: { nodes: Record<string, number>; rels: Record<string, number> }): string[];
