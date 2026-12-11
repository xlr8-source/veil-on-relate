// The five Without-AI question templates (contracts/relate_templates.json, format ubograph-templates/1): load, validate, fill in.
// Every visible string of a template (label, sentence, field labels) is in the contract file. The few words an answer needs that no
// template owns are RESULT_TEXT below, read from contracts/ui_text.json (relate.result).
import raw from '../../../contracts/relate_templates.json';
import uiText from '../../../contracts/ui_text.json';
import { ContractError, arr, bool, int, obj, oneOf, str, type JsonObject } from '../contracts/common';

export const TEMPLATES_FORMAT = 'ubograph-templates/1';
export const FIELD_TYPES = ['company', 'int'] as const;

export interface TemplateField {
  key: string; type: (typeof FIELD_TYPES)[number]; label: string; required: boolean;
  min?: number; max?: number; default?: number;
}
export type SentencePart = string | { field: string };
export type ArgSpec = Record<string, string | number>;
export interface Template {
  id: string; label: string; sentence: SentencePart[]; fields: TemplateField[];
  /** A name from the typed tool registry (src/ubograph/tools.py TOOLS). */
  tool: string;
  /** Tool args: a number, or `$field` for the value of a field. */
  args: ArgSpec;
  /** The shown query. `$$arg$$` in the text is a literal int taken from the tool args (a depth bound cannot be a parameter). */
  cypher: { name: string; text: string; params: ArgSpec };
}
export interface Templates { format: typeof TEMPLATES_FORMAT; items: Template[] }
export type TemplateArgs = Record<string, string | number>;

export const COMPANY_ID = /^c:[A-Za-z0-9]{1,32}$/;
const DOLLAR = /^\$([A-Za-z_]\w*)$/;

function argSpec(x: unknown, p: string, fields: Set<string>): ArgSpec {
  const o = obj(x, p);
  const out: ArgSpec = {};
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'number' && Number.isInteger(v)) out[k] = v;
    else if (typeof v === 'string') {
      const m = DOLLAR.exec(v);
      if (!m || !fields.has(m[1]!)) throw new ContractError(`${p}.${k}`, 'must be an integer or `$field` naming a field of this template');
      out[k] = v;
    } else throw new ContractError(`${p}.${k}`, 'must be an integer or `$field`');
  }
  return out;
}

function template(x: unknown, p: string): Template {
  const o = obj(x, p, ['id', 'label', 'sentence', 'fields', 'tool', 'args', 'cypher']);
  const fields = arr(o.fields, `${p}.fields`, (f, fp): TemplateField => {
    const fo = obj(f, fp, ['key', 'type', 'label', 'required']);
    const type = oneOf(fo.type, `${fp}.type`, FIELD_TYPES);
    const out: TemplateField = { key: str(fo.key, `${fp}.key`), type, label: str(fo.label, `${fp}.label`), required: bool(fo.required, `${fp}.required`) };
    if (type === 'int') {
      out.min = int(fo.min, `${fp}.min`);
      out.max = int(fo.max, `${fp}.max`, out.min);
      if (fo.default !== undefined) out.default = int(fo.default, `${fp}.default`, out.min, out.max);
    }
    return out;
  });
  const keys = new Set(fields.map((f) => f.key));
  if (keys.size !== fields.length) throw new ContractError(`${p}.fields`, 'keys must be unique');
  const sentence = arr(o.sentence, `${p}.sentence`, (s, sp): SentencePart => {
    if (typeof s === 'string') return s;
    const so = obj(s, sp, ['field']);
    const key = str(so.field, `${sp}.field`);
    if (!keys.has(key)) throw new ContractError(sp, `names a field that is not there: ${key}`);
    return { field: key };
  });
  const inSentence = sentence.filter((s): s is { field: string } => typeof s !== 'string').map((s) => s.field).sort();
  if (inSentence.join() !== [...keys].sort().join()) throw new ContractError(`${p}.sentence`, 'must show every field exactly once');
  const args = argSpec(o.args, `${p}.args`, keys);
  const co = obj(o.cypher, `${p}.cypher`, ['name', 'text', 'params']);
  const params = argSpec(co.params, `${p}.cypher.params`, keys);
  const text = str(co.text, `${p}.cypher.text`);
  for (const m of text.matchAll(/\$\$(\w+)\$\$/g)) {
    const a = args[m[1]!];
    const intField = typeof a === 'string' && fields.some((f) => `$${f.key}` === a && f.type === 'int');
    if (typeof a !== 'number' && !intField) throw new ContractError(`${p}.cypher.text`, `$$${m[1]}$$ must be an integer tool arg`);
  }
  const used = new Set([...text.matchAll(/(?<!\$)\$([A-Za-z_]\w*)/g)].map((m) => m[1]!));
  for (const k of used) if (!(k in params)) throw new ContractError(`${p}.cypher.params`, `the query uses $${k} and params has no ${k}`);
  for (const k of Object.keys(params)) if (!used.has(k)) throw new ContractError(`${p}.cypher.params`, `${k} is in params and not in the query`);
  return {
    id: str(o.id, `${p}.id`), label: str(o.label, `${p}.label`), sentence, fields, tool: str(o.tool, `${p}.tool`), args,
    cypher: { name: str(co.name, `${p}.cypher.name`), text, params },
  };
}

export function parseTemplates(x: unknown): Templates {
  const o = obj(x, 'templates', ['format', 'items']);
  if (o.format !== TEMPLATES_FORMAT) throw new ContractError('templates.format', `must be ${TEMPLATES_FORMAT}`);
  const items = arr(o.items, 'templates.items', template);
  if (new Set(items.map((t) => t.id)).size !== items.length) throw new ContractError('templates.items', 'ids must be unique');
  return { format: TEMPLATES_FORMAT, items };
}

export const TEMPLATES: Templates = parseTemplates(raw);
export const templateById = (id: string): Template | undefined => TEMPLATES.items.find((t) => t.id === id);

export type Resolved =
  | { ok: true; values: TemplateArgs; toolArgs: JsonObject }
  | { ok: false; code: 'bad_args' | 'same_company'; field: string | null; text: string };

/** Words of answers and refusals that no template owns. They live in contracts/ui_text.json (relate.result); this is the same table under its TS names. */
const R = uiText.relate.result;
export const RESULT_TEXT = {
  pickCompany: R.pick_company,
  notCompany: R.not_company,
  layers: R.layers,
  samePair: R.same_pair,
  notFound: R.not_found,
  empty: R.empty as Record<string, string>,
  failed: R.failed,
  noShare: R.no_share as string,
  noticeTitle: R.notice_title,
  cypherTitle: R.cypher_title,
  title: R.title as Record<string, string>,
  col: R.col,
  shaping: R.shaping as Record<string, string[]>,
};

export const fill = (s: string, vars: Record<string, string | number>): string => s.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? ''));

/** "1 layer", "8 layers". */
export const layersWord = (n: number): string => `${n} ${n === 1 ? 'layer' : 'layers'}`;

const spec = (s: ArgSpec, values: TemplateArgs): Record<string, string | number> =>
  Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'string' ? values[DOLLAR.exec(v)![1]!]! : v]));

/** Check what the visitor filled in against the template's fields. Never throws: a refusal says which field and why. */
export function resolveValues(t: Template, given: TemplateArgs): Resolved {
  const values: TemplateArgs = {};
  for (const f of t.fields) {
    let v = given[f.key];
    if (f.type === 'company') {
      if (v === undefined || v === '') return { ok: false, code: 'bad_args', field: f.key, text: RESULT_TEXT.pickCompany };
      if (typeof v !== 'string' || !COMPANY_ID.test(v)) return { ok: false, code: 'bad_args', field: f.key, text: RESULT_TEXT.notCompany };
    } else {
      if (v === undefined && f.default !== undefined) v = f.default;
      if (typeof v !== 'number' || !Number.isInteger(v) || v < (f.min ?? -Infinity) || v > (f.max ?? Infinity)) {
        return { ok: false, code: 'bad_args', field: f.key, text: fill(RESULT_TEXT.layers, { min: f.min ?? 0, max: f.max ?? 0 }) };
      }
    }
    values[f.key] = v;
  }
  if (t.id === 'path' && values.a === values.b) return { ok: false, code: 'same_company', field: 'b', text: RESULT_TEXT.samePair };
  return { ok: true, values, toolArgs: spec(t.args, values) as JsonObject };
}

/** The shown query for these (already validated) values: params filled, `$$arg$$` written in as a literal int. */
export function renderCypher(t: Template, values: TemplateArgs): { name: string; text: string; params: JsonObject } {
  const args = spec(t.args, values);
  const text = t.cypher.text.replace(/\$\$(\w+)\$\$/g, (_m, k: string) => {
    const n = args[k];
    if (typeof n !== 'number' || !Number.isInteger(n)) throw new ContractError(`cypher.${k}`, 'must be an integer');
    const ref = DOLLAR.exec(String(t.args[k]));
    const field = ref ? t.fields.find((f) => f.key === ref[1]) : undefined;
    if (field && (n < (field.min ?? -Infinity) || n > (field.max ?? Infinity))) throw new ContractError(`cypher.${k}`, `must be from ${field.min} to ${field.max}`);
    return String(n);
  });
  return { name: t.cypher.name, text, params: spec(t.cypher.params, values) as JsonObject };
}

/** The question in words. `values` hold the text to show for each field (a company name, a layer count). */
export function sentenceText(t: Template, values: Record<string, string | number>): string {
  return t.sentence.map((p) => (typeof p === 'string' ? p : String(values[p.field] ?? ''))).join('');
}
