// A small reader that cuts Cypher text into coloured pieces. It never changes the text: joined together the pieces are
// exactly the input, so what is copied is what is shown.
export type CypherTokenKind = 'keyword' | 'param' | 'string' | 'number' | 'comment' | 'text';
export interface CypherToken { kind: CypherTokenKind; text: string }

const KEYWORDS = new Set([
  'MATCH', 'OPTIONAL', 'WHERE', 'RETURN', 'WITH', 'ORDER', 'BY', 'LIMIT', 'SKIP', 'AS', 'AND', 'OR', 'NOT', 'XOR', 'IN', 'IS', 'NULL',
  'DISTINCT', 'UNWIND', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'EXISTS', 'COUNT', 'COLLECT', 'STARTS', 'ENDS', 'CONTAINS', 'ASC', 'DESC',
  'UNION', 'ALL', 'TRUE', 'FALSE', 'CALL', 'YIELD',
]);

const PIECES = /(\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|(\$[A-Za-z_][A-Za-z0-9_]*)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)/g;

export function tokenizeCypher(text: string): CypherToken[] {
  const out: CypherToken[] = [];
  let last = 0;
  const plain = (to: number) => {
    if (to > last) out.push({ kind: 'text', text: text.slice(last, to) });
  };
  for (const m of text.matchAll(PIECES)) {
    const at = m.index ?? 0;
    let kind: CypherTokenKind;
    if (m[1] !== undefined) kind = 'comment';
    else if (m[2] !== undefined) kind = 'string';
    else if (m[3] !== undefined) kind = 'param';
    else if (m[4] !== undefined) kind = 'number';
    else if (KEYWORDS.has(m[5]!.toUpperCase()) && m[5] === m[5]!.toUpperCase()) kind = 'keyword';
    else continue; // a plain word stays inside the surrounding text run
    plain(at);
    out.push({ kind, text: m[0] });
    last = at + m[0].length;
  }
  plain(text.length);
  return out;
}
