// The TypeScript twin of src/ubograph/names.py (norm and tri_vec). The rules are in contracts/trigram_vectors.json and the golden cases of that
// file pin both languages. Marks are dropped by the pinned table contracts/combining_marks.json, never by the engine's own Unicode data
// (JS \p{M} and Python's combining class disagree on marks with class 0). The tab loader uses these two functions to give every Company and
// Entity a `tri` vector, exactly as the Python store builder does.
import marksFile from '../../../contracts/combining_marks.json';

/** (phrase, replacement). A TRAILING run of whole tokens equal to a phrase is replaced, once, longest phrase first. */
export const SUFFIX_TABLE: readonly (readonly [string, string])[] = [
  ['LIMITED', 'LTD'],
  ['PUBLIC LIMITED COMPANY', 'PLC'],
  ['LIMITED LIABILITY PARTNERSHIP', 'LLP'],
  ['COMPANY', 'CO'],
  ['CORPORATION', 'CORP'],
  ['INCORPORATED', 'INC'],
  ['SOCIETE ANONYME', 'SA'],
];
export const DEFAULT_DIM = 128;

const RANGES = marksFile.ranges as unknown as readonly (readonly [number, number])[];
const STARTS = RANGES.map((r) => r[0]);

/** True when the code point is in the pinned mark table (binary search over sorted, disjoint ranges). */
function isMark(cp: number): boolean {
  let lo = 0;
  let hi = STARTS.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (STARTS[mid]! <= cp) { at = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return at >= 0 && cp <= RANGES[at]![1];
}

/** The normal form used for search and for the name vector: NFKD, marks deleted, upper case, `&` as AND, [A-Z0-9] tokens, suffix table. */
export function norm(name: string): string {
  let s = '';
  for (const ch of name.normalize('NFKD')) if (!isMark(ch.codePointAt(0)!)) s += ch;
  s = s.toUpperCase().replaceAll('&', ' AND ');
  let tokens = s.replace(/[^A-Z0-9]+/g, ' ').split(' ').filter(Boolean);
  let best: [number, string] | null = null;
  for (const [phrase, abbr] of SUFFIX_TABLE) {
    const words = phrase.split(' ');
    const k = words.length;
    if (tokens.length >= k && words.every((w, i) => tokens[tokens.length - k + i] === w) && (best === null || k > best[0])) best = [k, abbr];
  }
  if (best) tokens = [...tokens.slice(0, tokens.length - best[0]), best[1]];
  return tokens.join(' ');
}

function fnv1a32(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
const enc = new TextEncoder();

/**
 * Signed hashed character-trigram vector: one space of padding each side, every trigram (by code point), FNV-1a 32 bit over UTF-8,
 * bucket = hash % dim, sign = +1 when bit 31 is 0, summed and L2 normalised. An empty input, or an all-zero sum, gives null.
 */
export function triVec(normName: string, dim: number = DEFAULT_DIM): number[] | null {
  if (!Number.isInteger(dim) || dim <= 0) throw new RangeError('dim must be a positive integer');
  if (!normName) return null;
  const chars = [...` ${normName} `];
  const vec = new Array<number>(dim).fill(0);
  for (let i = 0; i < chars.length - 2; i++) {
    const h = fnv1a32(enc.encode(chars[i]! + chars[i + 1]! + chars[i + 2]!));
    vec[h % dim]! += h >>> 31 === 0 ? 1 : -1;
  }
  const len = Math.sqrt(vec.reduce((a, x) => a + x * x, 0));
  return len === 0 ? null : vec.map((x) => x / len);
}
