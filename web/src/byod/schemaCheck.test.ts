// @vitest-environment node
// The shared schema check (17c): one table and one set of words for `make pack` and the page.
import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { CAPS, projectionKeys } from '../core/relate/pack.mjs';
import { PACK_LIMITS, RL_LIMITS, SCHEMA_OPTIONAL, SCHEMA_TABLE, checkCounts, checkSchema, factsFromPackLines, type SchemaFacts } from './schemaCheck.mjs';

const REPO = resolve(__dirname, '..', '..', '..');
const good = (): SchemaFacts => ({
  nodes: Object.fromEntries(Object.entries(SCHEMA_TABLE.nodes).map(([l, keys]) => [l, { count: 3, keys: [...keys] }])),
  links: Object.fromEntries(Object.entries(SCHEMA_TABLE.links).map(([t, keys]) => [t, { count: 2, keys: [...keys] }])),
});

describe('the schema table cannot drift from the load templates', () => {
  it('lists the keys the pack carries per label', () => {
    const proj = projectionKeys(REPO);
    for (const l of ['Company', 'Entity', 'Person', 'Meta'] as const) expect([...SCHEMA_TABLE.nodes[l]!, ...(SCHEMA_OPTIONAL[l] ?? [])].sort()).toEqual(proj[l]);
    for (const t of ['CONTROLS', 'OFFICER_OF'] as const) expect([...SCHEMA_TABLE.links[t]!].sort()).toEqual(proj[t].filter((k) => k !== 'src' && k !== 'dst'));
  });
  it('holds the same size caps as the pack builder', () => {
    expect(PACK_LIMITS.rawBytes).toBe(CAPS.rawBytes);
    expect(PACK_LIMITS.gzBytes).toBe(CAPS.gzBytes);
  });
});

describe('checkSchema', () => {
  it('passes a complete schema', () => expect(checkSchema(good())).toEqual([]));
  it('names a missing label', () => {
    const f = good();
    delete f.nodes.Company;
    expect(checkSchema(f)).toEqual(['The data has no Company nodes. Explore needs the label Company.']);
  });
  it('treats a label with no nodes as missing', () => {
    const f = good();
    f.nodes.Person = { count: 0, keys: [] };
    expect(checkSchema(f)).toEqual(['The data has no Person nodes. Explore needs the label Person.']);
  });
  it('names a missing property on its label', () => {
    const f = good();
    f.nodes.Company = { count: 3, keys: SCHEMA_TABLE.nodes.Company!.filter((k) => k !== 'name') };
    expect(checkSchema(f)).toEqual(['Company nodes have no property name. Explore needs it.']);
  });
  it('names a missing link type and a missing link property', () => {
    const f = good();
    delete f.links.CONTROLS;
    f.links.OFFICER_OF = { count: 2, keys: SCHEMA_TABLE.links.OFFICER_OF!.filter((k) => k !== 'role') };
    expect(checkSchema(f)).toEqual(['The data has no CONTROLS links. Explore needs the link type CONTROLS.', 'OFFICER_OF links have no property role. Explore needs it.']);
  });
  it('does not need MAYBE_SAME', () => {
    const f = good();
    expect(f.links.MAYBE_SAME).toBeUndefined();
    expect(checkSchema(f)).toEqual([]);
  });
  it('says what is wrong, never a stack', () => {
    const f: SchemaFacts = { nodes: { Thing: { count: 1, keys: ['id'] } }, links: {} };
    const out = checkSchema(f);
    expect(out.length).toBeGreaterThan(3);
    for (const m of out) expect(m).not.toMatch(/\bat \S+:\d+|Error:|undefined/);
  });
  it('caps a long list', () => {
    const out = checkSchema({ nodes: {}, links: {} });
    expect(out.length).toBeLessThanOrEqual(7);
  });
});

describe('factsFromPackLines', () => {
  it('reads labels, link types and keys from pack lines, and the page and the CLI agree on the words', () => {
    const lines: [string, Record<string, unknown>][] = [['Company', { id: 'c:1', name: 'x' }], ['CONTROLS', { id: 'r1', src: 'a', dst: 'b', strength: 1 }]];
    const f = factsFromPackLines(lines);
    expect(f.nodes.Company).toEqual({ count: 1, keys: ['id', 'name'] });
    expect(f.links.CONTROLS).toEqual({ count: 1, keys: ['id', 'strength'] });
    expect(checkSchema(f).slice(0, 2)).toEqual(['Company nodes have no property address_shared. Explore needs it.', 'Company nodes have no property category. Explore needs it.']);
    const whole = factsFromPackLines([['Company', Object.fromEntries(SCHEMA_TABLE.nodes.Company!.map((k) => [k, 'x']))], ['Person', Object.fromEntries(SCHEMA_TABLE.nodes.Person!.map((k) => [k, 'x']))]]);
    expect(checkSchema(whole)).toContain('The data has no Entity nodes. Explore needs the label Entity.');
  });
});

describe('checkCounts: the same check on the counts read from an opened .rl store', () => {
  const full = { nodes: { Company: 34, Entity: 5, Person: 6 }, rels: { CONTROLS: 30, MAYBE_SAME: 0, OFFICER_OF: 11 } };
  it('passes the counts of small.rl and of the demo', () => {
    expect(checkCounts(full)).toEqual([]);
    expect(checkCounts({ nodes: { Company: 5000, Entity: 600, Person: 4000 }, rels: { CONTROLS: 6000, MAYBE_SAME: 0, OFFICER_OF: 25 } })).toEqual([]);
  });
  it('a file with no ownership data (the wrong-schema file counts as all zero) gets the existing wrong-schema sentences', () => {
    const out = checkCounts({ nodes: { Company: 0, Entity: 0, Person: 0 }, rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 } });
    expect(out).toEqual([
      'The data has no Company nodes. Explore needs the label Company.', 'The data has no Entity nodes. Explore needs the label Entity.',
      'The data has no Person nodes. Explore needs the label Person.', 'The data has no CONTROLS links. Explore needs the link type CONTROLS.',
      'The data has no OFFICER_OF links. Explore needs the link type OFFICER_OF.',
    ]);
  });
  it('names only what is missing, and does not ask for Meta (the tab never counts it)', () => {
    expect(checkCounts({ ...full, nodes: { ...full.nodes, Entity: 0 } })).toEqual(['The data has no Entity nodes. Explore needs the label Entity.']);
  });
});

describe('RL_LIMITS', () => {
  it('holds a file of up to 25 MB (the protocol cap) and more than the 8.6 MB demo database', () => {
    expect(RL_LIMITS.bytes).toBe(25 * 1024 * 1024);
    expect(RL_LIMITS.bytes).toBeGreaterThan(8_593_408);
  });
});
