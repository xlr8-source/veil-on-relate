// The notice card: one line for every way a live question can end without an answer, drawn the same way by the live door (hosted.ts) and the key
// door (keyDoor.ts). Its own module because main.tsx loads keyDoor.ts in the first chunk: this file may hold only words and types, never answer.ts
// (present.ts, bind.ts and the view binder would come with it, and the page's first chunk would carry the live path with no key held).
import uiText from '../../../contracts/ui_text.json';
import type { ExploreStep, ViewState } from '../backend/types';
import type { Notice, UiPayload } from '../contracts/ui';
import type { AgentErrorCode } from './contract';
import { NOTICE } from './strings';

export const TITLES = (uiText as unknown as { titles: { answer: string; notice: string } }).titles;

/** Every way a live question can end without an answer, and the two inputs that are never sent: typed Cypher and a card's command. */
export type NoticeCode = AgentErrorCode | 'cypher' | 'command';

/** Each code's line (design sec 4 table). too_large, bad_question and aborted read as an unfinished question; bad_response (the door answered, but not with a turn) as its own line, not as unreachable. */
const LINE_OF: Record<NoticeCode, keyof typeof NOTICE> = {
  verification_failed: 'verification', unknown_tool: 'unfinished', bad_args: 'unfinished',
  bad_request: 'switchedOff', too_large: 'unfinished', stale_client: 'stale', bad_origin: 'switchedOff', bad_sig: 'switchedOff',
  turn_ceiling: 'unfinished', question_ceiling: 'unfinished', daily_cap: 'dailyCap', rate_limited: 'busy', closed: 'switchedOff',
  no_key: 'switchedOff', budget_exhausted: 'budget', door_error: 'switchedOff', upstream_auth: 'switchedOff', upstream_error: 'problem',
  upstream_timeout: 'timeout', not_found: 'switchedOff',
  unreachable: 'unreachable', bad_response: 'unreadable', no_answer: 'unfinished', turn_limit: 'unfinished', bad_question: 'unfinished', relate_down: 'relateDown', tab_not_ready: 'tabNotReady',
  aborted: 'unfinished', relate_required: 'relateRequired',
  cypher: 'cypher', command: 'command',
};

/** The line for a code; a code this page does not know gets the plain "had a problem" line. */
export function noticeText(code: NoticeCode): string {
  return NOTICE[Object.hasOwn(LINE_OF, code) ? LINE_OF[code] : 'problem'];
}

export function viewState(nodes: string[], edges: string[], focus: string | null): ViewState {
  return { v: 1, caption: '', nodes, edges, highlight: { nodes, edges, style: 'plain' }, focus };
}

/**
 * One notice card, level info, nothing lit and no caption (a refused worked example is drawn the same way). `cooldown` (whole seconds, only a
 * 429 gives one) rides on the step, so the panel can lock its field for that long and open it again by itself.
 */
export function noticeStep(code: NoticeCode, cooldown?: number): ExploreStep {
  const notice: Notice = { kind: 'notice', key: 'c0', title: TITLES.notice, refs: { nodes: [], edges: [] }, truncated: false, level: code === 'relate_required' ? 'refused' : 'info', code, text: noticeText(code) };
  const ui: UiPayload = {
    format: 'ubograph-ui/1', source: { kind: 'answer', tools: [], digests: [] }, caption: null, components: [notice],
    sync: { highlight: { nodes: [], edges: [] }, glow: [], focus: null }, mascot: null,
  };
  return { envelopes: [], state: viewState([], [], null), ui, source: 'agent', ...(cooldown === undefined ? {} : { cooldown }) };
}
