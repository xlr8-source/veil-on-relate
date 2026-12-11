// A saved case: the Explore view as one short address, #/explore?mode=relate&case=<text>. The text is base64url of a small JSON object, so a case
// opens from a bookmark, a shared link or the static public build with no backend and no account. Decoding never throws and never trusts the text:
// every field is checked against a strict shape (a number, a pattern or a fixed list), and anything else is "not ok" (the page then opens as usual).
//
// What a case holds (short keys keep the address short):
//   d  the store the case was saved on: the dataset (data/datasets.ts), or for the visitor's open file 'f' and the first 15 hex of its bytes' sha256 (caseStore);
//      a case of another store is stale here
//   f  the Trace form of an older version: q the question, a and b the companies of its slots, n the layer count, r 1 when its answer was on screen. Read, so an old case still opens; never written, and ignored on open (OWNER-963: the form is gone)
//   w  the graph view: s the size step (always written: Explore opens on 1k, so Focus is no default), p the company card that was pinned
//   t  the Trace report's subject (TRACE-LIFE-948, owner #950): one of the report's example names (company, person, holding, officer, agent) or a
//      company id. The Person example is kept by its name, so no person id goes into a case. Absent: the report opens on its start state (no subject: the search, a hint and the company list).
//   x  the worked example the chat answered (an id of the page's example list, never question or answer text): opening the case replays it, so the
//      chat answer is back (BUG-EXPLORE-1127, D-42). Free-text chat is never in a case.
//   g  RESERVED, not written yet: the Guided step of Trace (the WOA-STORY lane fills it)
//   c  RESERVED, not written yet: zoom and pan, [x, y, zoom]; the camera lives in layout units tied to the live simulation and the stage size,
//      so it is not portable across screens until the renderer reports it relative to its own fit
// The mode (Ask or Trace) is the address's own ?mode=, not part of the text. Nothing personal and no chat text is ever in a case: company ids and
// settings only (a person's id is not accepted anywhere, so a real register's officer ids can never reach an address or the saved list).
import reportExamples from '../../../contracts/report_examples.json';
import { parseDataset } from '../data/datasets';
import { SIZE_STEPS, type SizeStep } from '../graph/sizes';
import type { ExploreMode } from '../pages/explore/modes';

export const CASE_PARAM = 'case';
export const CASE_VERSION = 1;
/** The longest encoded text a case may have. A real one is about 120 characters. */
export const CASE_MAX = 512;

export interface FormPart { q: string; a?: string; b?: string; n?: number; r?: 1 }
export interface ViewPart { s?: SizeStep; p?: string }
export interface SavedCase {
  v: typeof CASE_VERSION;
  d: string;
  /** A case saved while Trace had its question form: read so it still opens, never written, ignored on open. */
  f?: FormPart;
  /** The Trace report's subject: an example name or a company id. */
  t?: string;
  /** The worked example the chat replays when the case opens. */
  x?: string;
  w?: ViewPart;
  g?: number;
  c?: readonly [number, number, number];
}
export type Decoded = { ok: true; value: SavedCase } | { ok: false };

const COMPANY = /^c:[A-Za-z0-9]{1,32}$/;
const TEMPLATE = /^[a-z][a-z0-9_]{0,31}$/;
const DATASET = /^[a-z][a-z0-9_-]{0,15}$/;
const EXAMPLE = /^[a-z][a-z0-9-]{0,39}$/;
const KEYS = { top: ['v', 'd', 'f', 't', 'x', 'w', 'g', 'c'], form: ['q', 'a', 'b', 'n', 'r'], view: ['s', 'p'] } as const;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const only = (o: Record<string, unknown>, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));
const whole = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;

function readForm(x: unknown): FormPart | null {
  if (!isObject(x) || !only(x, KEYS.form)) return null;
  const { q, a, b, n, r } = x;
  if (typeof q !== 'string' || !TEMPLATE.test(q)) return null;
  if (a !== undefined && !(typeof a === 'string' && COMPANY.test(a))) return null;
  if (b !== undefined && !(typeof b === 'string' && COMPANY.test(b))) return null;
  if (n !== undefined && !whole(n, 0, 99)) return null;
  if (r !== undefined && r !== 1) return null;
  return { q, ...(a !== undefined ? { a } : {}), ...(b !== undefined ? { b } : {}), ...(n !== undefined ? { n } : {}), ...(r !== undefined ? { r } : {}) };
}

function readView(x: unknown): ViewPart | null {
  if (!isObject(x) || !only(x, KEYS.view)) return null;
  const { s, p } = x;
  if (s !== undefined && !(typeof s === 'string' && (SIZE_STEPS as readonly string[]).includes(s))) return null;
  if (p !== undefined && !(typeof p === 'string' && COMPANY.test(p))) return null;
  return { ...(s !== undefined ? { s: s as SizeStep } : {}), ...(p !== undefined ? { p } : {}) };
}

function read(x: unknown): SavedCase | null {
  if (!isObject(x) || !only(x, KEYS.top) || x['v'] !== CASE_VERSION) return null;
  const { d, f, t, x: example, w, g, c } = x;
  if (typeof d !== 'string' || !DATASET.test(d)) return null;
  const out: SavedCase = { v: CASE_VERSION, d };
  if (f !== undefined) { const form = readForm(f); if (!form) return null; out.f = form; }
  if (t !== undefined) { if (typeof t !== 'string' || !(Object.hasOwn(EXAMPLES, t) || COMPANY.test(t))) return null; out.t = t; }
  if (example !== undefined) { if (typeof example !== 'string' || !EXAMPLE.test(example)) return null; out.x = example; }
  if (w !== undefined) { const view = readView(w); if (!view) return null; out.w = view; }
  if (g !== undefined) { if (!whole(g, 0, 99)) return null; out.g = g; }
  if (c !== undefined) {
    if (!Array.isArray(c) || c.length !== 3 || !c.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
    out.c = [c[0], c[1], c[2]];
  }
  return out;
}

const EXAMPLES: Record<string, string> = reportExamples;

/** What a case keeps of the report's subject: the example's name when the subject is one, else a company id, else nothing (any other person). */
export function caseSubject(id: string | null | undefined): string | null {
  if (!id) return null;
  const example = Object.keys(EXAMPLES).find((name) => EXAMPLES[name] === id);
  return example ?? (COMPANY.test(id) ? id : null);
}

/** The report subject a case's `t` opens on: an example's id, or the company id itself. */
export const subjectOfT = (t: string): string => EXAMPLES[t] ?? t;

const b64 = (s: string): string => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** The case as address text. Every value in a case is ASCII (ids and numbers matched above), so btoa takes it as it is. */
export function encodeCase(c: SavedCase): string {
  return b64(JSON.stringify(c));
}

/** The case a text names, or { ok: false } for anything that is not exactly a case of this version. Never throws. */
export function decodeCase(text: string): Decoded {
  if (typeof text !== 'string' || text.length === 0 || text.length > CASE_MAX || !/^[A-Za-z0-9_-]+$/.test(text)) return { ok: false };
  try {
    const padded = text.replace(/-/g, '+').replace(/_/g, '/');
    const value = read(JSON.parse(atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))));
    return value ? { ok: true, value } : { ok: false };
  } catch {
    return { ok: false };
  }
}

const split = (hash: string): { path: string; query: URLSearchParams } => {
  const i = hash.indexOf('?');
  return { path: i < 0 ? hash : hash.slice(0, i), query: new URLSearchParams(i < 0 ? '' : hash.slice(i + 1)) };
};
const isExplore = (path: string) => /^#?\/explore\/?$/.test(path);

/**
 * The address of a case: the mode first (Ask is the default and writes none), the dataset key if the address had one, then the case. A question
 * handed over (ask) and an older case do not carry over.
 */
export function caseAddress(from: string, mode: ExploreMode, c: SavedCase): string {
  const { query } = split(from);
  const data = query.get('data');
  const parts = [...(mode === 'relate' ? ['mode=relate'] : []), ...(data ? [`data=${encodeURIComponent(data)}`] : []), `${CASE_PARAM}=${encodeCase(c)}`];
  return `#/explore?${parts.join('&')}`;
}

/** The case text in an Explore address; null when there is none, it is empty, or the address is another page. */
export function readCaseParam(hash: string): string | null {
  const { path, query } = split(hash);
  return isExplore(path) ? query.get(CASE_PARAM) || null : null;
}

/** The same address with the case key removed (the page opened as usual: a reload must not try the case again). */
export function dropCaseParam(hash: string): string {
  const { path, query } = split(hash);
  query.delete(CASE_PARAM);
  const rest = query.toString();
  return rest ? `${path}?${rest}` : path;
}

/** The dataset the page is showing: the address's data key through the app's own rule (this build holds the demo world only). */
export function currentDataset(hash: string): string {
  return parseDataset(split(hash).query.get('data'));
}

/** The store a case belongs to: the address's dataset while the page shows it (`source` 'demo'), else the open file, named by its bytes (Explore's source). */
export function caseStore(source: string, hash: string): string {
  return source === 'demo' ? currentDataset(hash) : `f${source.slice(0, 15)}`;
}
