import { describe, expect, it } from 'vitest';
import { tokenizeCypher } from './cypher';

describe('Cypher tokens (for colour only: the text is never changed)', () => {
  const q = 'MATCH p = (top)-[:CONTROLS*1..8]->(c:Company)\nWHERE c.id = $id AND c.name = "A B" // note\nRETURN p LIMIT 201';
  it('joins back to exactly the input', () => {
    expect(tokenizeCypher(q).map((t) => t.text).join('')).toBe(q);
    expect(tokenizeCypher('').length).toBe(0);
  });
  it('tags keywords, parameters, strings, numbers and comments', () => {
    const t = tokenizeCypher(q);
    const kinds = (k: string) => t.filter((x) => x.kind === k).map((x) => x.text);
    expect(kinds('keyword')).toEqual(['MATCH', 'WHERE', 'AND', 'RETURN', 'LIMIT']);
    expect(kinds('param')).toEqual(['$id']);
    expect(kinds('string')).toEqual(['"A B"']);
    expect(kinds('comment')).toEqual(['// note']);
    expect(kinds('number')).toContain('201');
  });
  it('does not treat a word inside a name as a keyword', () => {
    expect(tokenizeCypher('MATCH (matcher:Company)').filter((x) => x.kind === 'keyword').map((x) => x.text)).toEqual(['MATCH']);
  });
  it('an unterminated string or a lone $ does not hang or lose text', () => {
    const s = 'RETURN "abc $ ';
    expect(tokenizeCypher(s).map((t) => t.text).join('')).toBe(s);
  });
});
