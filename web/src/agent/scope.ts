// The scope line, never twice in a row (AI-BRAIN design sec 6; AI-REACH S3 sec 2, kept in B7). The prompt cannot hold "not twice",
// so the page does: a scope answer is an answer with no ok tool result whose text starts with the prompt's own scope words
// (contracts/prompts/chat.md: 'one sentence starting "I can only help with"'; scope.test.ts pins the two together).
// The model's scope words are never shown (FIX-INT-AIB F1): a scope answer is the page's own SCOPE_LINE, which starts with the same words.
import uiText from '../../../contracts/ui_text.json';
import type { Session } from './session';
import type { ToolRun } from './tools';

export const SCOPE_RE = /^\s*I can only help with\b/i;

/** The one line a scope answer shows: what the page answers, and two questions the page already offers (fixtures/try_asking.json). */
export const SCOPE_LINE: string = (uiText as unknown as { agent: { scope_line: string } }).agent.scope_line;

export const isScopeAnswer = (text: string, tools: readonly ToolRun[]): boolean => !tools.some((t) => t.ok) && SCOPE_RE.test(text);

/** lastScope per page session: true while the last answer shown in it was a scope answer. No session, no memory. */
const lastScope = new WeakMap<Session, boolean>();

/** Records this answer and says whether it may be shown: a scope answer right after another scope answer may not. */
export function scopeMayShow(session: Session | undefined, scope: boolean): boolean {
  const twice = scope && session !== undefined && lastScope.get(session) === true;
  if (session) lastScope.set(session, scope);
  return !twice;
}
