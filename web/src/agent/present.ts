// `present` (AI-BRAIN-DESIGN sec 1, 2.1, 2.3): the model's last tool. Its one input is a view spec as JSON text. The page parses it, numbers this
// question's results r1, r2 (each tool call that worked, in order), binds it to them and, when it binds, draws it. No further model turn is spent.
import { ContractError } from '../contracts/common';
import type { RelateEngine } from '../relate/engine';
import { parseViewSpec } from '../genui/spec';
import { bindView, type Bound } from './bind';
import { defaultView, questionResult } from './defaultView';
import { toRows, type Rows } from './rows';
import { NO_ANSWER_CARD } from './strings';
import type { ToolRun } from './tools';
import type { BoundView } from './viewParts';

/** This question's results as tables r1, r2: every tool call that worked and returned something, in call order. */
export const rowsOf = (tools: ToolRun[]): Rows[] => tools.filter((t) => t.ok && t.result !== null).map((t, i) => toRows(t, `r${i + 1}`));

/** The page graph's name for a node id, or null when the engine holds none. */
export function nameFrom(engine: RelateEngine): (id: string) => string | null {
  return (id) => {
    try {
      return engine.chips?.([id], []).nodes[0]?.text ?? null;
    } catch {
      return null;
    }
  };
}

/** The model's spec text, bound to the results so far; a refusal carries the reason the model may read. */
export function bindPresent(json: unknown, tools: ToolRun[], engine: RelateEngine, question: string): Bound {
  if (typeof json !== 'string' || json.trim() === '' || json.length > 3000) return { ok: false, reason: 'The spec must be one JSON text of 1 to 3,000 characters.' };
  const results = rowsOf(tools);
  try {
    return bindView(parseViewSpec(json), results, { question, name: nameFrom(engine) });
  } catch (e) {
    if (e instanceof ContractError) return { ok: false, reason: e.message };
    throw e;
  }
}

/** What the page draws when the model gave no usable spec: the default view of the best result, or null when nothing was read. */
export const fallbackView = (tools: ToolRun[], engine: RelateEngine, question?: string): BoundView | null => defaultView(rowsOf(tools), (c) => nameFrom(engine)(c.id) ?? c.name, question);

/** A rejected answer can show a card when a result was read about the named subject. */
export function evidenceView(tools: ToolRun[], engine: RelateEngine, question: string): BoundView | null {
  const rows = rowsOf(tools);
  if (!rows.length) return null;
  const subject = questionResult(rows, question);
  if (subject) return defaultView([subject], (c) => nameFrom(engine)(c.id) ?? c.name);
  return { lead: NO_ANSWER_CARD, blocks: [], footer: null, lit: { nodes: [], edges: [] } };
}
