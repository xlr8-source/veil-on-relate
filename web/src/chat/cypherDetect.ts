// Raw Cypher typed in the chat (design addendum D 17.2.3). It runs on the RAW text, before any normalising, because labels,
// property names and string literals are case sensitive. First match wins:
//  1. a fenced block returns its inside; 2. a `cypher:` or `cql:` prefix returns the rest;
//  3. a first word that opens a Cypher clause, together with a labelled node pattern or a relationship pattern, returns the whole text.
// Write keywords are detected on purpose: a write attempt must reach the server's read-only guard and be refused in the open,
// instead of being sent to a model as English.
const FIRST_WORDS = new Set(['MATCH', 'OPTIONAL', 'WITH', 'UNWIND', 'RETURN', 'CALL', 'CREATE', 'MERGE', 'DELETE', 'DETACH', 'SET', 'REMOVE', 'DROP', 'LOAD', 'FOREACH']);
const NODE_PATTERN = /\(\s*[A-Za-z_]\w*\s*:\s*[A-Za-z_]\w*/;
const REL_PATTERN = /\)\s*<?-\s*\[/;
const FENCE = /^\s*```(?:cypher)?[ \t]*\r?\n?([\s\S]*?)```\s*$/i;

export const CYPHER_MAX = 2000;

export function detectCypher(raw: string): string | null {
  const fenced = FENCE.exec(raw);
  if (fenced) {
    const inside = fenced[1]!.trim();
    return inside === '' ? null : inside;
  }
  const prefix = /^\s*(?:cypher|cql)\s*:\s*([\s\S]*)$/i.exec(raw);
  if (prefix) {
    const rest = prefix[1]!.trim();
    return rest === '' ? null : rest;
  }
  const first = /^\s*([A-Za-z]+)/.exec(raw)?.[1]?.toUpperCase();
  if (first && FIRST_WORDS.has(first) && (NODE_PATTERN.test(raw) || REL_PATTERN.test(raw))) return raw.trim();
  return null;
}
