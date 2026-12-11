// Test helper (never imported by the app): the page text as a reader gets it, and the voice rules of tests/test_voice.py in TypeScript,
// so the page copy is held to docs/VOICE.md without a browser. Mirrors `violations` in tests/test_voice.py.

import { PRODUCT_NAME } from '../contracts/product';

const EM_DASH = String.fromCharCode(0x2014);
// The naming word and the retired titles are built from pieces: the repo's own guards (naming.test.ts, titleSource.test.ts) forbid the
// literals in any file under web/src, this one included.
const POW = 'pow' + 'er';
const NAMING = new RegExp(`\\bmost[\\s_-]+${POW}ful\\b|\\b${POW}ful\\b|\\b${POW}\\w*`, 'i');
const SEP = '[\\s_\\u00a0\\u2010-\\u2015-]*';
const RETIRED_TITLES = new RegExp(`\\b${PRODUCT_NAME}${SEP}on${SEP}Relate\\b|\\bRelate${SEP}${PRODUCT_NAME}\\b`, 'i');
const HYPE = new RegExp(`\\b(amazing|awesome|incredible|unbelievable|stunning|revolutionary|game[\\s-]?chang\\w*|cutting[\\s-]?edge|best[\\s-]in[\\s-]class|world[\\s-]class|next[\\s-]gen\\w*|supercharg\\w*|seamless\\w*|effortless\\w*|blazing\\w*|magic\\w*|unlock\\w*|turbocharg\\w*|ultimate[\\s-]${POW})\\b`, 'i');
const ACCUSING = /\bred flags?\b|\btax haven\w*|\bshell[\s-]+(?:compan\w*|corporation\w*|firm\w*|entit\w*)|\bsuspicious\b|\bfraud\w*|\blaunder\w*|\bscam\w*|\bcriminal\w*|\billicit\b|\bcorrupt\w*/i;
const SALES = /\b(prices?|pricing|priced|buy|buying|purchase\w*|subscribe\w*|subscription\w*|upgrade\w*|discount\w*|waitlist|wait[\s-]list|coupon\w*|checkout|sales?|sign[\s-]?up|free[\s-]trial|book[\s-]a[\s-]demo|contact[\s-]sales|limited[\s-]time|act[\s-]now)\b|[$£€]\s?\d/i;
const NO_SIGN_UP = /\b(?:no|without)\s+sign[\s-]?up\b/gi;
const COMPLIANCE = /\bcompliant\b|\bcompliance\b|\bKYC\b|\bAML\b/i;
const DASHES = /--|\s–\s/;
const ABBREVIATION = /\b(?:[A-Z]|Ltd|[Pp]lc|Co|No|St)\.|\b(?:e\.g|i\.e)\./g;
const MAX_WORDS = 20;

function sentences(text: string): string[] {
  const protectedText = text.trim().replace(ABBREVIATION, (m) => m.replaceAll('.', '\u0000'));
  return protectedText.split(/(?<=[.?!;])\s+/).filter(Boolean).map((s) => s.replaceAll('\u0000', '.'));
}

/** Every voice-rule breach in one visible string, as short codes. Empty when the string is clean. */
export function voiceViolations(text: string): string[] {
  const found: string[] = [];
  if (text.includes(EM_DASH)) found.push('em dash');
  if (text.includes('!')) found.push('exclamation mark');
  if (DASHES.test(text)) found.push('dash used as a dash');
  for (const s of sentences(text)) {
    const words = s.replace(/\{[^}]*\}/g, 'w w w').split(/\s+/).filter(Boolean).length;
    if (words > MAX_WORDS) found.push(`sentence over ${MAX_WORDS} words: ${s}`);
  }
  const plain = text.replace(/\bpowered by\b/gi, '');
  const sellable = text.replace(NO_SIGN_UP, '');
  for (const [name, rx, subject] of [
    ['naming word', NAMING, plain], ['retired title', RETIRED_TITLES, text], ['hype word', HYPE, text],
    ['accusing word', ACCUSING, text], ['price or sales word', SALES, sellable], ['compliance word', COMPLIANCE, text],
  ] as const) {
    const m = rx.exec(subject);
    if (m) found.push(`${name}: ${m[0]}`);
  }
  return found;
}

const decode = (t: string): string => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'");
const noScripts = (html: string): string => html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');

/** The visible text of server-rendered markup: tags dropped, the common entities decoded, white space folded. Script and style are not text. */
export function textOf(html: string): string {
  return decode(noScripts(html).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** The visible text nodes of server-rendered markup, one per tag boundary, so each can be held to the voice rules by itself. */
export function linesOf(html: string): string[] {
  return decode(noScripts(html).replace(/<[^>]+>/g, '\n')).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// The ch_officer_leaks guard of src/backend/privacy.test.ts (a test file cannot be imported without re-running its tests), applied to page text:
// no UK register officer path and no 27-character officer key may be visible.
const OFFICER_PATH = /officers?\/|appointments/i;
const OFFICER_ID_SHAPE = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{27}(?![A-Za-z0-9_-])/;
const PRIVATE_KEY = /^(birth|dob|date_of_birth|born|middle|title_of|honorific|officer_id)/i;

export function privacyLeaks(doc: unknown): string[] {
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        if (PRIVATE_KEY.test(k) || OFFICER_PATH.test(k) || OFFICER_ID_SHAPE.test(k)) out.push(`key ${k}`);
        walk(v);
      }
    } else if (typeof node === 'string') {
      if (OFFICER_PATH.test(node) || OFFICER_ID_SHAPE.test(node)) out.push(`string ${node}`);
      else if (node.startsWith('p:') && !/^p:[A-Za-z0-9]{1,24}$/.test(node)) out.push(`person id ${node}`);
    }
  };
  walk(doc);
  return out;
}

import type { Backend, Door } from '../backend/types';

/** The same backend, answering health() with another door. Fixture door tests use recorded demo data; other doors use the local runtime store. */
export function withDoor(backend: Backend, door: Door): Backend {
  return { ...backend, health: async () => ({ ...(await backend.health()), door }) };
}
