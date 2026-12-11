// OWNER-1025 (owner #1025): unsaved work. The visitor asked a question, opened a Trace company or pinned a company card, and no Saved cases row (or case in the address) holds it yet.
// Then a refresh or a closed tab asks the browser to confirm (its own generic dialog: the page adds no words), and the work is kept in sessionStorage so a reload can offer to bring it back.
//   - What is work, and what is saved, is DERIVED from what the page published to the bridge and from the Saved cases list, never a flag: opening a saved case is therefore not unsaved work,
//     and Save case, New case or removing a row move the answer by themselves. Only questions, the Trace company and the pinned card count; the graph size and highlights alone do not.
//   - The record is a Saved cases row that has no name yet. Restore opens it through the bridge exactly as opening a row does, and Save as case writes it through keep.ts exactly as the button does.
import { caseBridge, type LiveExample, type LiveSubject, type NoticeKind } from './bridge';
import { keepChat, readChat, type StoredTurn } from './chat';
import { nameOf, takeAll, writeCase, type Taken } from './keep';
import { loadList } from './list';
import { CASE_VERSION, decodeCase, encodeCase, type SavedCase, type ViewPart } from './schema';
import type { ExploreMode } from '../pages/explore/modes';

export const UNSAVED_KEY = 'veil:explore:unsaved:v1';
const TEXT_MAX = 2000;

/** The work in progress: the part of the page a case can keep, and the mode and store it was made in. */
export interface Unsaved {
  v: 1;
  mode: ExploreMode;
  /** The store (caseStore) the work was made on: a case opens only on its own store. */
  d: string;
  report: { t: string; name: string } | null;
  view: ViewPart | null;
  example: LiveExample | null;
  chat: StoredTurn[] | null;
}

interface Held { c: SavedCase; chat: readonly StoredTurn[] | undefined }

/** The same chat: the same questions in the same order. (The answers and the graph state they left are a function of the questions; only turns are work.) */
function sameChat(a: readonly StoredTurn[], b: readonly StoredTurn[]): boolean {
  return a.length === b.length && a.every((t, i) => t.role === b[i]!.role && (t.role !== 'user' || t.text === (b[i] as { text: string }).text));
}

type Parts = Omit<Taken, 'name'>;

/** Which parts of `parts` a Saved cases row of store `d` (or the case in the address) already holds: the chat, the Trace company, the pinned card. */
function heldParts(parts: Parts, d: string, addressText: string | null): { asked: boolean; chat: boolean; report: boolean; pin: boolean } {
  const chat = keepChat(parts.thread);
  const asked = !!parts.thread && parts.thread.length > 0;
  const t = parts.report?.t ?? null;
  const pin = parts.view?.p ?? null;
  const held: Held[] = [...loadList().map((r) => ({ text: r.text, chat: r.chat })), ...(addressText ? [{ text: addressText, chat: undefined }] : [])]
    .flatMap((r) => { const got = decodeCase(r.text); return got.ok && got.value.d === d ? [{ c: got.value, chat: r.chat }] : []; });
  const exampleOnly = asked && parts.thread!.every((turn) => turn.example === true);
  return {
    asked,
    chat: chat !== null && held.some((h) => (h.chat !== undefined && sameChat(h.chat, chat)) || (exampleOnly && parts.example !== null && h.c.x === parts.example.id)),
    report: t !== null && held.some((h) => h.c.t === t),
    pin: pin !== null && held.some((h) => h.c.w?.p === pin),
  };
}

/**
 * The unsaved work on the page now, or null (nothing to save, or everything is in a row). `d` is the store on screen; `addressText` the case in the address, if any (a case you came
 * by is not work of yours until you add to it); `carried` the Trace company the reader opened and then left by switching to Ask.
 */
export function unsavedNow(mode: ExploreMode | null, d: string, addressText: string | null, carried: LiveSubject | null = null): Unsaved | null {
  const taken = takeAll();
  const all = taken.report === null && carried !== null ? { ...taken, report: carried } : taken; // the report publishes its company only while Trace is the open tab: `carried` is the one the reader left there
  const t = all.report?.t ?? null;
  const pin = all.view?.p ?? null;
  const got = heldParts(all, d, addressText);
  if (!got.asked && t === null && pin === null) return null;
  if (!((got.asked && !got.chat) || (t !== null && !got.report) || (pin !== null && !got.pin))) return null;
  return { v: 1, mode: mode ?? 'ai', d, report: t !== null ? { t, name: all.report!.name } : null, view: all.view, example: all.example, chat: keepChat(all.thread) };
}

/** True when the record has something a reload could bring back (a question answered, a Trace company, a pinned card). A question not yet answered arms the warning but leaves no record. */
export const holds = (u: Unsaved): boolean => u.chat !== null || u.report !== null || (u.view?.p ?? null) !== null;

// ---- the record in sessionStorage -------------------------------------------------------------------------------------------------------

const area = (): Storage | null => {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage; } catch { return null; }
};
const obj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const text = (x: unknown, max: number): x is string => typeof x === 'string' && x.length > 0 && x.length <= max;

/** The record kept for this tab, checked again (storage is not trusted), or null. */
export function readUnsaved(): Unsaved | null {
  try {
    const raw = area()?.getItem(UNSAVED_KEY);
    if (!raw) return null;
    const x: unknown = JSON.parse(raw);
    if (!obj(x) || x['v'] !== 1 || (x['mode'] !== 'ai' && x['mode'] !== 'relate') || typeof x['d'] !== 'string') return null;
    const { report, view, example, chat } = x;
    if (report !== null && !(obj(report) && typeof report['t'] === 'string' && text(report['name'], TEXT_MAX))) return null;
    if (example !== null && !(obj(example) && typeof example['id'] === 'string' && text(example['question'], TEXT_MAX))) return null;
    if (view !== null && !obj(view)) return null;
    const turns = chat === null ? null : readChat(chat);
    if (chat !== null && turns === null) return null;
    // the case parts are checked by the schema itself: the same strict reader a case address goes through
    const c: SavedCase = {
      v: CASE_VERSION, d: x['d'], ...(report ? { t: (report as { t: string }).t } : {}), ...(example ? { x: (example as { id: string }).id } : {}), ...(view ? { w: view as ViewPart } : {}),
    };
    const got = decodeCase(encodeCase(c));
    if (!got.ok) return null;
    return {
      v: 1, mode: x['mode'], d: got.value.d,
      report: report ? { t: got.value.t!, name: (report as { name: string }).name } : null,
      view: got.value.w ?? null,
      example: example ? { id: got.value.x!, question: (example as { question: string }).question } : null,
      chat: turns,
    };
  } catch { return null; }
}

/** Keeps the record for this tab, or (null) forgets it. Blocked or full storage is ignored: the leave warning still works. */
export function writeUnsaved(u: Unsaved | null): void {
  try {
    if (u === null) area()?.removeItem(UNSAVED_KEY);
    else area()?.setItem(UNSAVED_KEY, JSON.stringify(u));
  } catch { /* the record is a convenience */ }
}

// ---- Restore and Save as case: the case path that already exists ---------------------------------------------------------------------------

/** Hands the work back to the page parts the way opening a Saved cases row does (bridge.request): the chat, the Trace company, the pinned card. The caller opens the mode. */
export function restoreUnsaved(u: Unsaved): void {
  const c: SavedCase = { v: CASE_VERSION, d: u.d, ...(u.report ? { t: u.report.t } : {}), ...(u.example ? { x: u.example.id } : {}), ...(u.view ? { w: u.view } : {}) };
  caseBridge.request(c, undefined, u.chat ?? (u.mode === 'ai' && !c.x ? [] : null), null);
}

/**
 * Saves the work as a case under its default name, through the function the Save case button writes with, and says so on the same notice line. Save case keeps one mode's parts (the chat in Ask,
 * the report's company in Trace), so work that holds both is kept as one row for each, the mode it was made in newest; a part some row already holds is not written again (when every part is in
 * a row, the mode it was made in is written anyway, since the visitor asked). Returns the notice.
 */
export function keepUnsaved(u: Unsaved): NoticeKind {
  const got = heldParts({ report: u.report, view: u.view, example: u.example, thread: u.chat }, u.d, null);
  const modes: ExploreMode[] = [];
  if (u.chat !== null && !got.chat) modes.push('ai');
  if (u.report !== null && !got.report) modes.push('relate');
  if (modes.length === 0) modes.push(u.mode);
  modes.sort((a, b) => Number(a === u.mode) - Number(b === u.mode)); // the mode it was made in is written last, so it is the newest row
  let kind: NoticeKind = 'saved';
  for (const mode of modes) {
    const parts = { report: mode === 'relate' ? u.report : null, view: u.view, example: mode === 'ai' ? u.example : null, thread: mode === 'ai' ? u.chat : null };
    const wrote = writeCase({ ...parts, name: nameOf(mode, parts) }, mode, u.d, '');
    const here: NoticeKind = wrote.refused ? 'chatTooLarge' : wrote.notice;
    if (kind === 'saved') kind = here;
  }
  caseBridge.say(kind);
  return kind;
}

// ---- the leave warning --------------------------------------------------------------------------------------------------------------------

/**
 * Arms the browser's leave dialog and keeps the record fresh as the page goes (`flush`). The work is checked again at the moment of leaving (`isDirty`), so a case saved a moment ago
 * does not ask. Browsers show their own generic dialog and ignore any text, so none is set (returnValue only has to be truthy). Returns the function that takes both handlers away.
 */
export function armLeave(win: Pick<Window, 'addEventListener' | 'removeEventListener'>, isDirty: () => boolean, flush: () => void): () => void {
  const onLeave = (e: Event) => {
    if (!isDirty()) return;
    flush();
    e.preventDefault();
    (e as BeforeUnloadEvent).returnValue = true; // the legacy form older browsers still need; it adds no words
  };
  const onHide = () => { if (isDirty()) flush(); };
  win.addEventListener('beforeunload', onLeave);
  win.addEventListener('pagehide', onHide);
  return () => { win.removeEventListener('beforeunload', onLeave); win.removeEventListener('pagehide', onHide); };
}
