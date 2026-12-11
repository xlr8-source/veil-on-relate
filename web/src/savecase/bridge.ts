// The bridge between the page parts and the Save case button. Explore.tsx stays as it was: the Trace report and the graph each PUBLISH what is on
// screen here, and the button reads it when it saves. A case that is opened goes the other way, in two stages, so a case that does not fit is
// rejected whole: first the worked example (the chat replays it), then the view part (the graph takes the size step and the pinned card).
// OWNER-963 (owner #963): Trace's question form is gone, so a case has no form stage. A case saved with the form (its `f` part) still opens: the part is ignored.
import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import type { Sync } from '../contracts/ui';
import type { StoredTurn } from './chat';
import type { SavedCase, ViewPart } from './schema';

/** The Trace report's subject: `t` as a case keeps it (null when a case cannot keep this subject, so Save case says so), `name` the words a list row is named from. */
export interface LiveSubject { t: string | null; name: string }
export type NoticeKind = 'saved' | 'partial' | 'chatTooLarge' | 'notKept' | 'subjectNotKept' | 'bad' | 'stale' | 'cleared';
export interface Notice { kind: NoticeKind; seq: number }
interface ChatControls { clear(saved: boolean): (() => void) | null; standing(): Sync }
interface ActiveRow { row: string; store: string }
interface Open { example: string | null; view: ViewPart | null; stage: 'example' | 'view' }
/** The worked example whose answer is on screen: its id (it goes into a case) and its question (it names the list row; it never goes into the address). */
export interface LiveExample { id: string; question: string }

export function createBridge() {
  let view: ViewPart | null = null;
  let subject: LiveSubject | null = null;
  let example: LiveExample | null = null;
  let chat: readonly StoredTurn[] | null = null; // the on-screen transcript, kept only in the local row when saved
  let chatWaiting: { turns: readonly StoredTurn[]; example: string | null } | null = null;
  let open: Open | null = null;
  let waitingSubject: { t: string | null } | null = null; // what the opened case asks of the report (its subject `t`, null: the default), taken by the report on every open, for the same store rule as the parts
  let store: string | null = null; // the store the waiting case was opened for (its `d`): only a page part of that store takes it
  let note: Notice | null = null;
  let active: ActiveRow | null = null;
  let chatControls: ChatControls | null = null;
  let undo: (() => void) | null = null;
  let last: string | null = null;
  let seq = 0;
  const listeners = new Set<() => void>();
  const tell = () => { for (const fn of [...listeners]) fn(); };
  // OWNER-1025: who wants to know when a page part publishes or withdraws what it holds (the unsaved-work check). Apart from `listeners`: those re-render the buttons on a case or a notice.
  const liveListeners = new Set<() => void>();
  const changed = () => { for (const fn of [...liveListeners]) fn(); };

  return {
    setView(v: ViewPart | null) { view = v; changed(); },
    live: () => ({ view }),
    /** The Trace report's subject as a case keeps it (schema caseSubject), and its name for the list row (TRACE-LIFE-948 fix f). */
    setSubject(s: LiveSubject | null) { subject = s; changed(); },
    liveSubject: (): LiveSubject | null => subject,
    setExample(e: LiveExample | null) { example = e; changed(); },
    liveExample: (): LiveExample | null => example,

    setChat(t: readonly StoredTurn[] | null) { chat = t; changed(); },
    /** Called whenever the view, the report's subject, the worked example or the chat is published or withdrawn. Returns the function that stops listening. */
    onLive(fn: () => void) { liveListeners.add(fn); return () => { liveListeners.delete(fn); }; },
    liveChat: (): readonly StoredTurn[] | null => chat,
    standing: () => chatControls?.standing(),
    bindChat(controls: ChatControls) {
      chatControls = controls;
      return () => { if (chatControls === controls) chatControls = null; };
    },
    activeRow: () => active?.row ?? null,
    markActive(next: ActiveRow | null) {
      if (active?.row === next?.row && active?.store === next?.store) return;
      active = next;
      tell();
    },
    startNewChat(saved: boolean) {
      const restore = chatControls?.clear(saved);
      active = null;
      chat = null;
      example = null;
      chatWaiting = null;
      open = null;
      waitingSubject = null;
      last = null;
      if (restore) {
        undo = restore;
        note = { kind: 'cleared', seq: ++seq };
      } else if (!undo) note = null;
      tell();
    },
    undoNewChat() {
      const restore = undo;
      undo = null;
      if (note?.kind === 'cleared') note = null;
      restore?.();
      tell();
    },
    dismissUndo() {
      if (note?.kind !== 'cleared') return;
      note = null;
      undo = null;
      tell();
    },

    /** A case to open. `text` is its address text: the button remembers it, so a remount does not open the same case again. `kept` is the chat its list row holds, if any. */
    request(c: SavedCase, text?: string, kept?: readonly StoredTurn[] | null, row: string | null = null) {
      store = c.d;
      active = row === null ? null : { row, store: c.d };
      if (note?.kind === 'cleared') note = null;
      undo = null;
      chatWaiting = kept ? { turns: kept, example: c.x ?? null } : null;
      open = { example: c.x ?? null, view: c.w ?? null, stage: c.x && !kept ? 'example' : 'view' };
      // a case for the report with no subject asks for the default; a case for the chat (a worked example, or a row that kept its chat) asks nothing of the report (round 2 P2-1)
      waitingSubject = c.t === undefined && (c.x || kept) ? null : { t: c.t ?? null };
      if (text !== undefined) last = text;
      tell();
    },
    // What waits, for a page part of the store `here` (useCaseStore): a case opened for another store gives it nothing.
    pendingExample: (here: string): string | null => (open?.stage === 'example' && here === store ? open.example : null),
    pendingView: (here: string): ViewPart | null => (open?.stage === 'view' && here === store ? open.view : null),
    pendingSubject: (here: string): { t: string | null } | null => (here === store ? waitingSubject : null),
    pendingChat: (here: string): readonly StoredTurn[] | null => (here === store ? chatWaiting?.turns ?? null : null),
    pendingChatExample: (here: string): string | null => (here === store ? chatWaiting?.example ?? null : null),
    acceptChat() { chatWaiting = null; tell(); },
    /** The report took the subject. No tell: the one that takes it is a listener already. */
    acceptSubject() { waitingSubject = null; },
    acceptExample() { if (open?.stage === 'example') { open.stage = 'view'; tell(); } },
    acceptView() { if (open?.stage === 'view') { open = null; tell(); } },
    reject(kind: 'bad' | 'stale') { open = null; chatWaiting = null; waitingSubject = null; active = null; undo = null; note = { kind, seq: ++seq }; tell(); },
    /** The store on screen is `here` (a swap, or a return to Explore after the file was opened or closed elsewhere): a case still waiting for another store is dropped (with no notice), and so is a row marker that belongs to another store. */
    keepOnly(here: string) {
      const dropPending = here !== store && (open !== null || chatWaiting !== null || waitingSubject !== null);
      const dropActive = active !== null && here !== active.store;
      if (dropPending) {
        open = null;
        chatWaiting = null;
        waitingSubject = null;
      }
      if (dropActive) active = null;
      if (dropPending || dropActive) tell();
    },
    lastOpened: () => last,

    say(kind: Exclude<NoticeKind, 'cleared'>) { undo = null; note = { kind, seq: ++seq }; tell(); },
    notice: (): Notice | null => note,
    clearNotice() { note = null; undo = null; tell(); },

    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    /** Back to nothing published, nothing pending, no notice (the tests; a page load starts clean anyway). */
    reset() { view = null; subject = null; example = null; chat = null; chatWaiting = null; open = null; waitingSubject = null; store = null; note = null; active = null; undo = null; last = null; tell(); },
  };
}

export type Bridge = ReturnType<typeof createBridge>;
/** The page's one bridge. */
export const caseBridge: Bridge = createBridge();

/** The store a page part shows, as caseStore names it (Explore provides it; 'demo' elsewhere). A part takes only a case opened for it. */
export const CaseStore = createContext('demo');
export const useCaseStore = (): string => useContext(CaseStore);

/** Re-renders the component on every change of the bridge. */
export function useBridge(bridge: Bridge = caseBridge): void {
  const [, set] = useState(0);
  useEffect(() => bridge.subscribe(() => set((n) => n + 1)), [bridge]);
}
