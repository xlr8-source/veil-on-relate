// What Save case writes, in one place: the Save case button (SaveCase.tsx) and the unsaved-work bar (unsaved.ts, OWNER-1025) both keep a case through it, so a case saved from the
// bar is exactly the case the button would have saved. `takeSnapshot` is what the open mode would save; `takeAll` is everything the page holds, whichever mode is open.
import { STEP_LABEL } from '../graph/sizes';
import type { ExploreMode } from '../pages/explore/modes';
import { caseBridge, type LiveExample, type LiveSubject, type NoticeKind } from './bridge';
import { keepChat, withStanding, type StoredTurn } from './chat';
import { addEntry, defaultName, lastWriteKept, subjectOf, type SavedEntry } from './list';
import { CASE_VERSION, encodeCase, type SavedCase, type ViewPart } from './schema';

export interface Taken {
  report: LiveSubject | null;
  view: ViewPart | null;
  example: LiveExample | null;
  thread: readonly StoredTurn[] | null;
  /** The name a new row starts with (the visitor may change it). */
  name: string;
}

/** The chat on screen, with the graph state the visitor left it in (the newest answer's). */
export function currentChat(): readonly StoredTurn[] | null {
  const chat = caseBridge.liveChat();
  const standing = caseBridge.standing();
  return chat && standing ? withStanding(chat, standing) : chat;
}

/** The name a new row of `mode` starts with: the company (or the first question), the mode, and the size step. */
export function nameOf(mode: ExploreMode | null, parts: Omit<Taken, 'name'>): string {
  const { report, view, example, thread } = parts;
  const question = example?.question ?? thread?.find((t) => t.role === 'user')?.text;
  const subject = report?.t ? report.name : question ? subjectOf(question) : null;
  return defaultName(mode ?? 'ai', subject, view?.s ? STEP_LABEL[view.s] : null);
}

/** What `mode` would save now: Ask keeps the chat and its worked example, Trace keeps the report's subject; both keep the graph view. */
export function takeSnapshot(mode: ExploreMode | null): Taken {
  const { view } = caseBridge.live();
  const parts = { report: mode === 'relate' ? caseBridge.liveSubject() : null, view, example: mode === 'ai' ? caseBridge.liveExample() : null, thread: mode === 'ai' ? currentChat() : null };
  return { ...parts, name: nameOf(mode, parts) };
}

/** Everything the page holds now, whichever mode is open: the chat, its worked example, the report's subject, the graph view. */
export function takeAll(): Omit<Taken, 'name'> {
  return { report: caseBridge.liveSubject(), view: caseBridge.live().view, example: caseBridge.liveExample(), thread: currentChat() };
}

export type Written =
  | { refused: true }
  | { refused: false; rows: SavedEntry[]; c: SavedCase; notice: Extract<NoticeKind, 'saved' | 'partial' | 'notKept' | 'subjectNotKept'> };

/** Adds the case `taken` makes in `mode` on store `d` to Saved cases, under `typed` (or its default name). Refused (nothing written) when the chat has answers and none fit a row. */
export function writeCase(taken: Taken, mode: ExploreMode, d: string, typed: string): Written {
  const { report, view, example, thread, name } = taken;
  const chat = keepChat(thread);
  if (!chat && thread?.some((turn) => turn.role === 'answer')) return { refused: true };
  // A shared case address can still replay an example by ID. Only the local row holds the original transcript.
  const c: SavedCase = { v: CASE_VERSION, d, ...(report?.t ? { t: report.t } : {}), ...(example ? { x: example.id } : {}), ...(view ? { w: view } : {}) };
  const rows = addEntry({ name: typed.trim() || name, mode, text: encodeCase(c), ...(chat ? { chat } : {}) });
  const partial = chat !== null && chat.length !== thread?.length;
  return { refused: false, rows, c, notice: !lastWriteKept() ? 'notKept' : partial ? 'partial' : report && !report.t ? 'subjectNotKept' : 'saved' };
}
