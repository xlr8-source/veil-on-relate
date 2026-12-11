// OWNER-1039 item 7: the leak cap. The prompt tells the model never to repeat its instructions, but a prompt is not a fence (security-and-hardening, LLM07), so the page
// checks the words it is about to show: ten words in a row copied from the system prompt or a tool's text, a tool's own name, or the data tag. A hit holds the model's words
// back (loop.ts judged), and the page shows its own default view of the rows instead. Ten words, because no real answer in the 1,733 U2 lines shares ten in a row with the
// prompt, while the fixed phrases the page and the tools write ("more than 25 up to 50 percent") are shorter.
import { CHAT } from './contract';

const RUN = 10;
const word = /[\p{L}\p{N}_']+/gu;
const wordsOf = (t: string): string[] => t.toLowerCase().match(word) ?? [];

/** Every description string of the tool list: the tool's own and each input's. */
const toolTexts = (): string[] => CHAT.tools.flatMap((t) => [t.description, ...Object.values(t.input_schema.properties).flatMap((p) => (typeof p.description === 'string' ? [p.description] : []))]);

let shingles: Set<string> | null = null;
function known(): Set<string> {
  if (shingles) return shingles;
  shingles = new Set<string>();
  for (const text of [CHAT.prompt, ...toolTexts()]) {
    const w = wordsOf(text);
    for (let i = 0; i + RUN <= w.length; i++) shingles.add(w.slice(i, i + RUN).join(' '));
  }
  return shingles;
}

/** Names that exist only in the instructions: the tools with an underscore in their name, and the data tag. No answer about companies needs one. */
const NAMES = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${[...CHAT.tools.map((t) => t.name).filter((n) => n.includes('_')), 'untrusted_data'].join('|')})(?![\\p{L}\\p{N}_])`, 'iu');

/** True when `text` quotes the system prompt or the tool text (RUN words in a row), or names a tool or the data tag. */
export function leaksInstructions(text: string): boolean {
  if (NAMES.test(text)) return true;
  const w = wordsOf(text);
  const seen = known();
  for (let i = 0; i + RUN <= w.length; i++) if (seen.has(w.slice(i, i + RUN).join(' '))) return true;
  return false;
}
