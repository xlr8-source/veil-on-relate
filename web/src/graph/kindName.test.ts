// OWNER-1027: one function names a node's kind, and every surface reads it (graph card, hover tip, Trace header, Trace search, Insights card).
// The words: a Person is a Person, a Company a Company (a Holding when it holds shares, owner ruling A), an Entity is an Entity with its
// jurisdiction, never a Company. A node that serves as an officer says so after a dot.
import { describe, expect, it } from 'vitest';
import type { NodeChip } from '../contracts/ui';
import { voiceViolations } from '../pages/testkit';
import { kindName, kindNames } from './kindName';

const chip = (id: string, label: NodeChip['label'], text: string, sub: string | null = null): NodeChip => ({ id, label, text, sub, badge: null });
const company = chip('c:1', 'Company', 'Brindle Mill Foods Ltd', 'ZZ000501');
const person = chip('p:1', 'Person', 'Jane D.', 'British, lives in the UK');
const entity = chip('e:1', 'Entity', 'Lysander Nominees Limited', 'Entity, Jersey');

describe('kindName: the one name of a node kind', () => {
  it('a company is a Company, a person is a Person', () => {
    expect(kindName(company)).toEqual({ word: 'Company', text: 'Company' });
    expect(kindName(person)).toEqual({ word: 'Person', text: 'Person' });
  });
  it('a company that holds shares is a Holding (owner ruling A)', () => {
    expect(kindName(company, { holds: true })).toEqual({ word: 'Holding', text: 'Holding' });
  });
  it('an entity is an Entity with its jurisdiction, and is never called a Company', () => {
    expect(kindName(entity)).toEqual({ word: 'Entity', text: 'Entity, Jersey' });
    expect(kindName(chip('e:2', 'Entity', 'Bare Quay Limited', 'Entity'))).toEqual({ word: 'Entity', text: 'Entity' });
    expect(kindName(chip('e:3', 'Entity', 'No Sub Limited'))).toEqual({ word: 'Entity', text: 'Entity' });
    for (const holds of [false, true]) expect(kindName(entity, { holds }).text).not.toMatch(/company/i);
  });
  it('an entity that serves as an officer reads "Entity, Jersey · corporate officer"', () => {
    expect(kindName(entity, { officer: true })).toEqual({ word: 'Entity', text: 'Entity, Jersey · corporate officer' });
    expect(kindName(chip('e:2', 'Entity', 'Bare Quay Limited', 'Entity'), { officer: true }).text).toBe('Entity · corporate officer');
  });
  it('an entity that holds shares says so, and an entity that does both says both', () => {
    expect(kindName(entity, { holds: true }).text).toBe('Entity, Jersey · holding');
    expect(kindName(entity, { holds: true, officer: true }).text).toBe('Entity, Jersey · holding · corporate officer');
  });
  it('a person or a company that serves as an officer says so too', () => {
    expect(kindName(person, { officer: true })).toEqual({ word: 'Person', text: 'Person · officer' });
    expect(kindName(company, { officer: true }).text).toBe('Company · corporate officer');
    expect(kindName(company, { holds: true, officer: true }).text).toBe('Holding · corporate officer');
  });
  it('a node it cannot place is a Node, never a Company', () => {
    expect(kindName(null)).toEqual({ word: 'Node', text: 'Node' });
    expect(kindName(undefined, { officer: true })).toEqual({ word: 'Node', text: 'Node' });
    expect(kindName({ label: 'Trust' as NodeChip['label'], sub: null }, { holds: true })).toEqual({ word: 'Node', text: 'Node' });
  });
});

describe('the words of a kind name keep the voice rules (no dash, no accusing or naming word)', () => {
  it('every name the function can give, with and without each fact', () => {
    for (const node of [company, person, entity, chip('e:2', 'Entity', 'Bare Quay Limited', 'Entity')]) {
      for (const holds of [false, true]) for (const officer of [false, true]) {
        const { word, text } = kindName(node, { holds, officer });
        expect(voiceViolations(word), word).toEqual([]);
        expect(voiceViolations(text), text).toEqual([]);
      }
    }
    expect(voiceViolations(kindName(null).text)).toEqual([]);
  });
});

describe('kindNames: the name of every node of a graph, from its own links', () => {
  const holder = chip('e:9', 'Entity', 'Acme Holdings SA', 'Entity, Luxembourg');
  const data = {
    nodes: [company, person, entity, holder],
    edges: [
      { id: 'k:1', type: 'OFFICER_OF' as const, src: 'e:1', dst: 'c:1', lo: null, hi: null, text: null },
      { id: 'k:2', type: 'OFFICER_OF' as const, src: 'p:1', dst: 'c:1', lo: null, hi: null, text: null },
      { id: 'k:3', type: 'CONTROLS' as const, src: 'e:9', dst: 'c:1', lo: 5001, hi: 7500, text: 'More than 50 to 75 percent of shares' },
    ],
  };
  it('reads the officer links out of a node and the share links out of a node', () => {
    const names = kindNames(data);
    expect(names.get('e:1')?.text).toBe('Entity, Jersey · corporate officer');
    expect(names.get('p:1')?.text).toBe('Person · officer');
    expect(names.get('e:9')?.text).toBe('Entity, Luxembourg · holding');
    expect(names.get('c:1')?.text).toBe('Company'); // officers and holders point at it; it serves nobody and holds nothing
    expect(kindNames(data)).toBe(names); // once per data object, like nodeKinds
  });
});
