// OWNER-1040: "who are you / what are you for / what can you do". The model only routes: for such a question it calls no tool and writes `I am the VEIL assistant [en]`
// (fr for a question in French). The page reads two things from that text, the marker and a language code from a closed set, and shows its own introduction
// (ui_text agent.identity) with three example questions built from the file that is open, as one card of the page (identityView: a lead and a block of next questions;
// OWNER-1041 type 08). Nothing else the model wrote is shown, so no unbound word reaches the page, as with the scope line (scope.ts), which is drawn the same way (scopeView). A wrong or missing code picks the wrong language of fixed text, never new words.
import { PRODUCT_NAME } from '../contracts/product';
import uiText from '../../../contracts/ui_text.json';
import type { Cell, NodeChip } from '../contracts/ui';
import type { RelateEngine, TemplateArgs, WholeId } from '../relate/engine';
import { askable, nextBlock } from './cardBlocks';
import { SCOPE_LINE } from './scope';
import type { ToolRun } from './tools';
import type { BoundView } from './viewParts';

export type IdentityLang = 'en' | 'fr';
type Texts = Record<IdentityLang, string>;
const T = (uiText as unknown as { agent: { identity: Texts; identity_try: Texts; identity_examples: Record<IdentityLang, string[]>; identity_fallback: Record<IdentityLang, string[]> } }).agent;

export const IDENTITY: Readonly<Texts> = T.identity;
export const IDENTITY_RE = new RegExp(`^\\s*I am the ${PRODUCT_NAME} assistant\\b\\s*(?:\\[(en|fr)\\])?`, 'i');

/** The language of the introduction the model asked for, or null: any other text, or any ok tool result (a data answer is never the introduction). */
export function identityLang(text: string, tools: readonly ToolRun[]): IdentityLang | null {
  if (tools.some((t) => t.ok)) return null;
  const m = IDENTITY_RE.exec(text);
  return m ? ((m[1]?.toLowerCase() as IdentityLang | undefined) ?? 'en') : null;
}

const isChip = (c: Cell): c is NodeChip => typeof c === 'object' && c !== null && 'id' in c && 'label' in c && 'text' in c;
/** A name from an uploaded file is untrusted: not empty, at most 80 code points, no control, format or line-separator character. */
const usable = (name: string): boolean => name.trim() !== '' && [...name].length <= 80 && !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(name);

/** The display names of the first table's rows of a whole-graph question, in its order, each with its id. Nothing when the engine has none or the question fails. */
async function namesOf(engine: RelateEngine, id: WholeId, args: TemplateArgs): Promise<{ id: string; name: string }[]> {
  if (typeof engine.whole !== 'function') return [];
  try {
    const r = await engine.whole(id, args);
    const table = r.ui.components.find((c) => c.kind === 'table');
    if (!table || table.kind !== 'table') return [];
    return table.rows.flatMap((row) => {
      const chip = Object.values(row.cells).find(isChip);
      return chip && usable(chip.text) ? [{ id: chip.id, name: chip.text }] : [];
    });
  } catch {
    return [];
  }
}

const fill = (template: string, name: string): string => template.split('{name}').join(name);

/**
 * Exactly three example questions from the open file (demo or upload), each a name its own fixed queries returned: everything about the first suggested company, who
 * controls the first deep one that is another company, what the biggest direct holder holds. A position with no usable row takes its nameless question.
 */
export async function identityExamples(engine: RelateEngine, lang: IdentityLang): Promise<string[]> {
  const [any, deep, top] = await Promise.all([
    namesOf(engine, 'suggest_companies', { k: 3, intent: 'any' }), namesOf(engine, 'suggest_companies', { k: 3, intent: 'deep' }), namesOf(engine, 'top_owners', { k: 1 }),
  ]);
  const first = any[0];
  const second = deep.find((r) => r.id !== first?.id);
  const holder = top[0];
  const picks = [first, second, holder];
  // a question the page may not offer (over 80 code points with a long name) takes its nameless one, so there are always three
  return picks.map((p, i) => {
    const q = p ? fill(T.identity_examples[lang][i]!, p.name) : '';
    return askable(q) ? q : T.identity_fallback[lang][i]!;
  });
}

const NOTHING = { nodes: [], edges: [] };
const card = (lead: string, title: string, examples: string[], lang?: IdentityLang): BoundView => {
  const next = nextBlock(title, examples);
  return { lead, blocks: next ? [next] : [], footer: null, lit: NOTHING, ...(lang ? { lang } : {}) };
};
/** The introduction as a card: its fixed text in the asked language (`lang` sets the card's direction), then the three examples as next questions. No footer: no query ran. */
export const identityView = (lang: IdentityLang, examples: string[]): BoundView => card(IDENTITY[lang], T.identity_try[lang], examples, lang);
/** The refusal as a card: the scope line, then the same three examples (English) as next questions, so "Try asking" is said once. */
export const scopeView = (examples: string[]): BoundView => card(SCOPE_LINE, T.identity_try.en, examples);
