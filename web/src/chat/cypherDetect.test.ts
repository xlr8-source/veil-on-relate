import { describe, expect, it } from 'vitest';
import { CYPHER_MAX, detectCypher } from './cypherDetect';

describe('detectCypher: raw text, first match wins', () => {
  it('a fenced block returns its inside, with or without the language word', () => {
    expect(detectCypher('```cypher\nMATCH (c:Company) RETURN c LIMIT 5\n```')).toBe('MATCH (c:Company) RETURN c LIMIT 5');
    expect(detectCypher('```\nMATCH (c:Company) RETURN c\n```')).toBe('MATCH (c:Company) RETURN c');
  });

  it('a cypher: or cql: prefix (any case) returns the rest', () => {
    expect(detectCypher('cypher: MATCH (c:Company) RETURN c')).toBe('MATCH (c:Company) RETURN c');
    expect(detectCypher('CQL:  anything at all ')).toBe('anything at all');
  });

  it('a clause word plus a labelled node pattern or a relationship pattern returns the whole text, case kept', () => {
    expect(detectCypher('match (c:Company {name: "Brindle"}) return c')).toBe('match (c:Company {name: "Brindle"}) return c');
    expect(detectCypher('MATCH (a)-[r]->(b) RETURN a')).toBe('MATCH (a)-[r]->(b) RETURN a');
    expect(detectCypher('  MATCH (p:Person)-[:OFFICER_OF]->(c) RETURN p LIMIT 3  ')).toBe('MATCH (p:Person)-[:OFFICER_OF]->(c) RETURN p LIMIT 3');
  });

  it('write keywords are detected on purpose, so the guard refuses them in the open', () => {
    expect(detectCypher('MATCH (n:Company) DETACH DELETE n')).not.toBeNull();
    expect(detectCypher('CREATE (n:Company {name: "x"})')).not.toBeNull();
  });

  it.each([
    'with only offshore owners',
    'remove the filter',
    'show only offshore',
    'match companies in jersey',
    'set colour by status',
    'return to the start',
    'Who controls Brindle Mill Foods Ltd?',
    'Show only the top 100',
    '',
    '   ',
    'cypher:',
    '```\n```',
  ])('English near-miss %j goes the normal route', (text) => {
    expect(detectCypher(text)).toBeNull();
  });

  // DN 17.2.3 as written: a first word that opens a clause (any case) plus a node pattern ANYWHERE routes the whole text as Cypher.
  // These plain-English questions are therefore sent as Cypher today. Documented current behaviour, not a wish: a stricter rule
  // (for example a node pattern right after the clause word) needs the spec owner. The same vectors belong in S2h's
  // cypher_detect_vectors.json so the Python and TypeScript detectors stay identical.
  it.each([
    'With Tesco (ticker: TSCO), who owns it?',
    'Return the owners of Acme (note: UK only)',
    'Call out (status: active) companies',
    'Match (colour: red) suppliers to the owner list',
    'Set (mode: strict) for the next question',
    'Delete (status: dormant) companies from the view',
  ])('plain English that reads as Cypher today %j is routed as Cypher, whole text, case kept', (text) => {
    expect(detectCypher(text)).toBe(text);
  });

  it('the limit is 2,000 characters', () => {
    expect(CYPHER_MAX).toBe(2000);
  });
});
