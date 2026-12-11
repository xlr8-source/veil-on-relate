import { CHAT, type SchemaProp, type ToolDef } from './contract';

export type Args = Record<string, string | number>;

const KNOWN_KEYWORDS = new Set(['type', 'description', 'minLength', 'maxLength', 'pattern', 'minimum', 'maximum', 'default']);
export const TOOL_DEFS = new Map<string, ToolDef>(CHAT.tools.map((t) => [t.name, t]));
// A keyword this checker does not know would be a bound it silently skips: refuse to load instead.
for (const t of CHAT.tools) {
  for (const [k, p] of Object.entries(t.input_schema.properties)) {
    for (const kw of Object.keys(p)) if (!KNOWN_KEYWORDS.has(kw)) throw new Error(`chat.json ${t.name}.${k}: unsupported schema keyword ${kw}`);
  }
}

const isPlainObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x) && [Object.prototype, null].includes(Object.getPrototypeOf(x));

/** The Worker replaces rejected model input with this marker so a tool can report an error without seeing the raw arguments. */
export const REJECTED_TOOL_INPUT = Object.freeze({ invalid: true });
export const isRejectedToolInput = (x: unknown): boolean =>
  isPlainObject(x) && Object.keys(x).length === 1 && Object.hasOwn(x, 'invalid') && x.invalid === true;

function checkValue(p: SchemaProp, v: unknown): boolean {
  if (p.type === 'string') {
    if (typeof v !== 'string' || v.trim() === '') return false;
    const n = [...v].length;
    if (p.minLength !== undefined && n < p.minLength) return false;
    if (p.maxLength !== undefined && n > p.maxLength) return false;
    return p.pattern === undefined || new RegExp(p.pattern, 'u').test(v);
  }
  if (typeof v !== 'number' || !Number.isInteger(v)) return false;
  return (p.minimum === undefined || v >= p.minimum) && (p.maximum === undefined || v <= p.maximum);
}

/** The checked args with defaults filled in, or the reason they are refused (the message names a schema key, never the input). */
export function checkArgs(def: ToolDef, input: unknown): Args | string {
  if (!isPlainObject(input)) return 'The input must be an object.';
  if (isRejectedToolInput(input)) return 'The arguments did not match this tool’s schema. Retry with valid arguments.';
  const props = def.input_schema.properties;
  for (const k of Object.keys(input)) if (!Object.hasOwn(props, k)) return 'The input has a key this tool does not take.';
  const out: Args = {};
  for (const [k, p] of Object.entries(props)) {
    const v = Object.hasOwn(input, k) ? input[k] : undefined;
    if (v === undefined) {
      if (def.input_schema.required.includes(k)) return `The input needs ${k}.`;
      if (p.default !== undefined) out[k] = p.default;
      continue;
    }
    if (!checkValue(p, v)) return `The ${k} value is not valid.`;
    out[k] = v as string | number;
  }
  return out;
}
