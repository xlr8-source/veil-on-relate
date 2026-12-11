// The small "Saved cases" list of this browser: the newest first, the same case once, at most LIST_MAX rows, in localStorage when there is any.
// Without storage (blocked, private mode) the list lives in memory for the visit and nothing throws (splitStore.ts is the precedent). Every row read
// back is checked again: a row that is not a name, a mode and a text that decodes as a case is dropped. A row holds the encoded case (company ids
// and settings only), the name the visitor gave it (it starts as the company, the mode and the size step), and, for a free-text Ask chat, that
// chat (chat.ts). The chat stays in this browser: the address, which can be shared, never carries it.
import type { ExploreMode } from '../pages/explore/modes';
import { readChat, type StoredTurn } from './chat';
import { decodeCase } from './schema';

export const LIST_KEY = 'veil:explore:cases:v1';
export const LIST_MAX = 12;
const NAME_MAX = 80;

/** One local row, with its optional transcript and the time it was saved. */
export interface SavedEntry { name: string; mode: ExploreMode; text: string; chat?: StoredTurn[]; savedAt?: number }

let memory: SavedEntry[] = [];
/** The last write to storage threw (full, blocked): the list of this visit is in `memory`, and the stored copy is older. */
let failed = false;

const clean = (s: string): string => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
const clip = (s: string): string => (s.length <= NAME_MAX ? s : `${s.slice(0, NAME_MAX - 1).trimEnd()}…`);

const MODE_WORD: Record<ExploreMode, string> = { ai: 'Ask', relate: 'Trace' };
const SUBJECT_MAX = 48;

/** The company a worked example is about: "Who controls X?" is X; any other question is itself. */
export function subjectOf(question: string): string {
  const q = clean(question);
  return /^who controls\s+\S/i.test(q) ? q.replace(/^who controls\s+/i, '').replace(/\s*\?$/, '') : q;
}

/** The name a new row starts with, which the visitor may change: the company (or the first question), the mode, and the size step, e.g. "Brindle Property Ltd, Ask, Focus". */
export function defaultName(mode: ExploreMode, subject: string | null, stepLabel: string | null): string {
  const who = subject ? clean(subject) : '';
  return clip([who ? (who.length <= SUBJECT_MAX ? who : `${who.slice(0, SUBJECT_MAX - 1).trimEnd()}…`) : '', MODE_WORD[mode], stepLabel ?? ''].filter(Boolean).join(', '));
}

function valid(x: unknown): x is SavedEntry {
  if (typeof x !== 'object' || x === null) return false;
  const e = x as Record<string, unknown>;
  return typeof e['name'] === 'string' && e['name'].length > 0 && e['name'].length <= NAME_MAX && (e['mode'] === 'ai' || e['mode'] === 'relate') && typeof e['text'] === 'string' && decodeCase(e['text']).ok;
}

/** A stored row, rebuilt from what is known: its chat is kept only if it is a good one (the case itself still opens without it). */
function row(e: SavedEntry): SavedEntry {
  const chat = readChat((e as { chat?: unknown }).chat);
  const savedAt = e.savedAt;
  return {
    name: e.name, mode: e.mode, text: e.text,
    ...(chat ? { chat } : {}),
    ...(typeof savedAt === 'number' && Number.isFinite(new Date(savedAt).getTime()) ? { savedAt } : {}),
  };
}

export function loadList(): SavedEntry[] {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(LIST_KEY);
    if (raw === null || failed) return memory;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(valid).map(row).slice(0, LIST_MAX) : [];
  } catch { return memory; }
}

function store(list: SavedEntry[]): SavedEntry[] {
  memory = list;
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(LIST_KEY, JSON.stringify(list)); failed = false; } catch { failed = true; /* the stored copy stays as it was; the visit reads `memory` */ }
  return list;
}

/** False when the last write to storage failed: the case is in the list for this visit only, and the caller must not say it is kept. */
export const lastWriteKept = (): boolean => !failed;

/** The same row: the same case, and for a case that holds a chat, the same name too (two chats on one view are two cases). */
const same = (a: SavedEntry, b: SavedEntry): boolean => a.text === b.text && ((!a.chat && !b.chat) || a.name === b.name);

/** Saves a case on top; the same case again replaces its row. Returns the new list. */
export function addEntry(e: SavedEntry): SavedEntry[] {
  const next = row({ ...e, name: clip(clean(e.name)) || 'Case', savedAt: Date.now() });
  return store([next, ...loadList().filter((x) => !same(x, next))].slice(0, LIST_MAX));
}

/** Removes the row of this case; `name` picks one of several rows that share a case. */
export function removeEntry(text: string, name?: string): SavedEntry[] {
  return store(loadList().filter((x) => x.text !== text || (name !== undefined && x.name !== name)));
}

export function clearList(): void {
  memory = [];
  failed = false;
  try { if (typeof localStorage !== 'undefined') localStorage.removeItem(LIST_KEY); } catch { /* nothing to clear */ }
}
